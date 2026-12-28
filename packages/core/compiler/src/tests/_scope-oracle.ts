/**
 * A scope ORACLE for the Plain Mode pre-pass: the TypeScript checker decides,
 * for every occurrence of a name, whether it refers to the plain-state binding.
 * The pre-pass must rewrite exactly those occurrences (`count` → `count()`),
 * and leave every other one — a shadowing function, parameter, class, enum,
 * namespace, merged namespace member — as written.
 *
 * Occurrences are compared in source order: the pre-pass neither reorders nor
 * duplicates an identifier in the shapes this oracle is given (a caller
 * checks the occurrence counts agree and skips a case where they do not).
 */
import ts from 'typescript'

/** Duplicate / redeclaration errors: the binding is ambiguous, so no oracle. */
const AMBIGUOUS = new Set([2300, 2395, 2440, 2451, 2567, 2652, 2813, 2814, 2433, 2434])

export interface OracleResult {
  /** Per occurrence of `name` in source order: does it read the plain state? */
  reads: boolean[]
  /** The case is not a clean program (syntax error or ambiguous binding). */
  invalid: string | null
}

const OPTIONS: ts.CompilerOptions = {
  noLib: true,
  allowJs: true,
  noEmit: true,
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  jsx: ts.JsxEmit.Preserve,
  experimentalDecorators: false,
  types: [],
}

function occurrences(sf: ts.SourceFile, name: string, from = 0): ts.Identifier[] {
  const out: ts.Identifier[] = []
  const visit = (n: ts.Node): void => {
    if (ts.isIdentifier(n) && n.text === name && n.getStart(sf) >= from) out.push(n)
    ts.forEachChild(n, visit)
  }
  visit(sf)

  return out
}

/** Is `id` the name being declared (not a reference)? */
function isDeclarationName(id: ts.Identifier): boolean {
  const p = id.parent as ts.Node & { name?: ts.Node }
  return p.name === id && !ts.isPropertyAccessExpression(p) && !ts.isQualifiedName(p)
}

/**
 * The binding an occurrence refers to — the checker's answer, except in two
 * places where TypeScript and the language disagree (checked against Node):
 *
 * - a decorator of a NAMED class expression (`@dec(count) class count {}`):
 *   the language evaluates class decorators outside the class, before its
 *   own name is bound; the checker resolves the name to the class itself;
 * - a parameter default and a function declared in the body
 *   (`function f(a = count) { function count() {} }`): a function with
 *   parameter expressions binds its body's declarations in a separate scope
 *   the defaults cannot see; the checker resolves the name to the function.
 *
 * There the oracle resolves the name as the scope around the class
 * expression, or around the function's parameters, does.
 */
function symbolFor(checker: ts.TypeChecker, id: ts.Identifier): ts.Symbol | undefined {
  const symbol = ts.isShorthandPropertyAssignment(id.parent) && id.parent.name === id
    ? checker.getShorthandAssignmentValueSymbol(id.parent)
    : checker.getSymbolAtLocation(id)
  const outside = (n: ts.Node): ts.Symbol | undefined =>
    checker.getSymbolsInScope(n.parent, ts.SymbolFlags.Value | ts.SymbolFlags.Alias).find((s) => s.name === id.text)
  for (let n: ts.Node = id; n.parent; n = n.parent) {
    const cls = n.parent
    if (ts.isDecorator(n) && ts.isClassExpression(cls) && cls.name?.text === id.text && symbol === checker.getSymbolAtLocation(cls.name)) {
      return outside(cls)
    }
  }
  const decl = symbol?.valueDeclaration
  const fn = decl && ts.isFunctionDeclaration(decl) && ts.isBlock(decl.parent) ? decl.parent.parent : undefined
  if (fn && ts.isFunctionLike(fn) && fn.parameters.some((p) => p.pos <= id.pos && id.end <= p.end)) {
    if (ts.isFunctionExpression(fn) && fn.name?.text === id.text) return checker.getSymbolAtLocation(fn.name)

    return outside(fn)
  }

  return symbol
}

/** The script kind a file is parsed as — the pre-pass's own choice (`.pyreon` is JSX). */
export function kindOf(file: string): ts.ScriptKind {
  if (file.endsWith('.ts')) return ts.ScriptKind.TS
  if (file.endsWith('.jsx') || file.endsWith('.pyreon')) return ts.ScriptKind.JSX
  return ts.ScriptKind.TSX
}

/** One case for the oracle: a module's text, and the file name it is parsed as. */
export interface OracleInput {
  code: string
  file?: string
}

interface Checked {
  sf: ts.SourceFile
  checker: ts.TypeChecker
  /** The case is not a clean program (syntax error or ambiguous binding), or the checker cannot check it. */
  invalid: string | null
}

/**
 * Parse and check every input, sharing ONE TypeScript program between them.
 *
 * A program per case costs a compiler host, a program and a type checker for
 * each ~150-character module; a grid of a few thousand cases spent most of
 * its time there (and V8 coverage doubles it). Each case is its own file, and
 * a file with an import or export is a module, so no case can see another's
 * bindings. A case that is a SCRIPT, or that augments the global scope, would
 * add globals a free name in another case could resolve to, so each of those
 * gets a program of its own.
 */
function checkMany(inputs: readonly OracleInput[]): Checked[] {
  const parsed = inputs.map((input, i) => {
    const kind = kindOf(input.file ?? 'c.tsx')
    const ext = kind === ts.ScriptKind.TS ? 'ts' : kind === ts.ScriptKind.JSX ? 'jsx' : 'tsx'
    const sf = ts.createSourceFile(`/case${i}.${ext}`, input.code, ts.ScriptTarget.ESNext, true, kind)

    return { sf, isolated: ts.isExternalModule(sf) && !/\bglobal\b/.test(input.code) }
  })
  const shared = checkProgram(parsed.filter((p) => p.isolated).map((p) => p.sf))

  return parsed.map((p) => shared.get(p.sf) ?? checkProgram([p.sf]).get(p.sf)!)
}

function checkProgram(sources: readonly ts.SourceFile[]): Map<ts.SourceFile, Checked> {
  const out = new Map<ts.SourceFile, Checked>()
  if (sources.length === 0) return out
  const files = new Map(sources.map((sf) => [sf.fileName, sf]))
  const host = ts.createCompilerHost(OPTIONS)
  host.getSourceFile = (f) => files.get(f)
  host.fileExists = (f) => files.has(f)
  host.readFile = (f) => files.get(f)?.text
  const program = ts.createProgram([...files.keys()], OPTIONS, host)
  const checker = program.getTypeChecker()
  for (const [i, sf] of sources.entries()) {
    try {
      out.set(sf, { sf, checker, invalid: faultIn(program, sf) })
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
      // TypeScript 6 recurses without end over some labelled loops. The checker is of no use after that.
      out.set(sf, { sf, checker, invalid: 'the checker does not end' })
      for (const [rest, checked] of checkProgram(sources.slice(i + 1))) out.set(rest, checked)

      return out
    }
  }

  return out
}

/** Why `sf` is not a clean program, or null. */
function faultIn(program: ts.Program, sf: ts.SourceFile): string | null {
  const syntax = program.getSyntacticDiagnostics(sf)
  if (syntax.length > 0) return `syntax: ${ts.flattenDiagnosticMessageText(syntax[0]!.messageText, ' ')}`
  const ambiguous = program.getSemanticDiagnostics(sf).find((d) => AMBIGUOUS.has(d.code))

  return ambiguous ? `ambiguous: ${ts.flattenDiagnosticMessageText(ambiguous.messageText, ' ')}` : null
}

/**
 * Resolve every occurrence of `name` in `code` (a module whose first
 * declaration of `name` is the plain binding), from offset `from` on, parsed
 * as `file` is (a \`.jsx\` file is JavaScript: \`a<b>function f(){}\` is a
 * comparison there, so \`f\` is an expression, not a hoisted declaration).
 */
export function resolveReads(code: string, name: string, from = 0, file = 'c.tsx'): OracleResult {
  return readsOf(checkMany([{ code, file }])[0]!, name, from)
}

/** `resolveReads` for many cases at once, in one program (see `checkMany`). */
export function resolveReadsMany(inputs: readonly OracleInput[], name: string): OracleResult[] {
  return checkMany(inputs).map((checked) => readsOf(checked, name, 0))
}

function readsOf({ sf, checker, invalid }: Checked, name: string, from: number): OracleResult {
  if (invalid !== null) return { reads: [], invalid }
  // The plain binding: a \`let ${name} = state(…)\` declaration, or an
  // \`import { ${name} }\` (imported state, passed to the pre-pass as knownSignals).
  const decl = occurrences(sf, name).find(
    (id) => (ts.isVariableDeclaration(id.parent) || ts.isImportSpecifier(id.parent)) && id.parent.name === id,
  )
  if (!decl) throw new Error(`[oracle] no declaration of the plain binding \`${name}\``)
  const state = checker.getSymbolAtLocation(decl)
  // A module-level function / class declaration of the plain binding's own
  // name is a redeclaration — a SyntaxError in JavaScript, which TypeScript
  // reports under other codes (\`export default\`) or not at all (an
  // unresolved import).
  const clash = sf.statements.some(
    (st) => (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name?.text === name,
  )
  if (clash) return { reads: [], invalid: `redeclares the plain binding \`${name}\`` }

  return {
    reads: occurrences(sf, name, from).map((id) => !isDeclarationName(id) && symbolFor(checker, id) === state),
    invalid: null,
  }
}

/** Per occurrence of `name` in compiled `code` (from offset `from`): was it rewritten to a call (`name()`)? */
export function rewrittenReads(code: string, name: string, from = 0, file = 'c.tsx'): boolean[] {
  const sf = ts.createSourceFile('/out.tsx', code, ts.ScriptTarget.ESNext, true, kindOf(file))

  return occurrences(sf, name, from).map(
    (id) => ts.isCallExpression(id.parent) && id.parent.expression === id && id.parent.arguments.length === 0,
  )
}

export const PRELUDE = `'use plain';\nimport { state } from '@pyreon/core/plain';\nlet count = state(0);\n`

/** `@C@` is the container; each wrapper binds (or does not bind) `count` around it. */
export const BINDINGS: Record<string, string> = {
  'no shadow (control)': 'function h() {\n@C@\n}',
  'function hoisted after use': 'function h() {\n@C@\nfunction count() { return 1 }\n}',
  'let after use': 'function h() {\n@C@\nlet count = 1\n}',
  'const pattern after use': 'function h() {\n@C@\nconst { count } = o\n}',
  'class after use': 'function h() {\n@C@\nclass count {}\n}',
  'enum after use': 'function h() {\n@C@\nenum count { a }\n}',
  var: 'function h() {\nvar count = 1;\n@C@\n}',
  let: 'function h() {\nlet count = 1;\n@C@\n}',
  'block const': '{\nconst count = 1;\n@C@\n}',
  class: '{\nclass count {};\n@C@\n}',
  parameter: 'function h(count) {\n@C@\n}',
  'catch parameter': 'try {} catch (count) {\n@C@\n}',
  'for-of binding': 'for (const count of xs) {\n@C@\n}',
  'static block function hoisted after use': 'class W { static {\n@C@\nfunction count() { return 1 }\n} }',
  'block function hoisted after use': '{\n@C@\nfunction count() { return 1 }\n}',
  'block const after use': '{\n@C@\nconst count = 1\n}',
  'switch case let after use': 'switch (k) { case 1:\n@C@\nbreak; default: let count = 1 }',
  'switch case function hoisted after use': 'switch (k) { case 1:\n@C@\nfunction count() { return 1 }\n}',
  'try body function hoisted after use': 'try {\n@C@\nfunction count() { return 1 }\n} catch {}',
  'catch body function hoisted after use': 'try {} catch {\n@C@\nfunction count() { return 1 }\n}',
  'finally body function hoisted after use': 'try {} finally {\n@C@\nfunction count() { return 1 }\n}',
  'declare function': 'function h() {\n@C@\ndeclare function count(): void\n}',
  'overload signatures': 'function h() {\nfunction count(a: number): number\nfunction count(a?: number) { return 1 }\n@C@\n}',
  // Strict code (every Plain Mode file is an ES module): a function binds in its
  // nearest block only, so none of these is in scope at the container.
  'function in a nested block, outside it': 'function h() {\n{ function count() { return 1 } }\n@C@\n}',
  'function in a sibling block': '{ function count() { return 1 } }\n@C@',
  'function in an if block': 'if (x) { function count() { return 1 } }\n@C@',
  'function in a try block': 'try { function count() { return 1 } } catch {}\n@C@',
  'function in a switch case': 'switch (k) { case 1: function count() { return 1 } }\n@C@',
  'function in a labelled block': 'L: { function count() { return 1 } }\n@C@',
  'overload pair in a block': '{ function count(a: number): void; function count(a?: number) { return 1 } }\n@C@',
  // A parameter default runs in the parameters' scope: the body's own \`var\`,
  // function and \`let\` names are not in it (the container sits in a default).
  'body var, container in a parameter default': 'function h(a = (() => {\n@C@\n})()) {\nvar count = 1\n}',
  'body function, container in a parameter default': 'function h(a = (() => {\n@C@\n})()) {\nfunction count() { return 1 }\n}',
  'body let, container in a parameter default (control)': 'function h(a = (() => {\n@C@\n})()) {\nlet count = 1\n}',
  'arrow body var, container in a parameter default': 'const h = (a = (() => {\n@C@\n})()) => {\nvar count = 1\n}',
  'method body var, container in a parameter default': 'class W { m(a = (() => {\n@C@\n})()) {\nvar count = 1\n} }',
  // ...but the parameters themselves are.
  'parameter, container in a later parameter default': 'function h(count, a = (() => {\n@C@\n})()) {}',
}

/** Whole programs outside the container × binding grid. */
export const EXTRA: Record<string, string> = {
  'import-equals at module level, state in a function':
    "'use plain';\nimport { state } from '@pyreon/core/plain';\nimport count = require('x');\nfunction h() {\nlet count = state(0);\ng(count)\n}",
  'parameter decorator resolves outside the method': `${PRELUDE}class K { m(@dec(count) count) {} }`,
  'parameter decorator sees no body function': `${PRELUDE}class K { m(@dec(count) a) { function count() {} } }`,
  'decorator call on the state': `${PRELUDE}@count(1) class A {}`,
  'decorator member chain on the state': `${PRELUDE}class K { @count.x m() {} }`,
  'a static block does not hoist into its function': `${PRELUDE}function f() { class C { static { function count() {} } }\ng(count) }`,
  'an index signature parameter is a name, not a read': `${PRELUDE}class K { [count: string]: number }\ng(count)`,
  'an abstract method parameter is a binding': `${PRELUDE}abstract class K { abstract m(count: number): void }\ng(count)`,
  'overload signature parameter': `${PRELUDE}export function fmt(count: number): string\nexport function fmt(x: any) { return String(x) }\ng(count)`,
  'two overload signatures': `${PRELUDE}export function fmt(count: number, n?: number): string;\nexport function fmt(count: string): string;\nexport function fmt(x: any) { return String(x) }`,
  'export declare function': `${PRELUDE}export declare function fmt(count: number): string\ng(count)`,
  'export default overload': `${PRELUDE}export default function fmt(count: number): string;\nexport default function fmt(x: any) { return String(x) }`,
  'this parameter in an overload': `${PRELUDE}export function fmt(this: Window, count: number): string\nexport function fmt(x: any) { return x }`,
  'destructured overload parameter': `${PRELUDE}export function fmt({ count }: { count: number }): string\nexport function fmt(x: any) { return x }`,
  'rest overload parameter': `${PRELUDE}export function fmt(...count: number[]): string\nexport function fmt(...x: any[]) { return x }`,
  'class method overload': `${PRELUDE}export class K { m(count: number): void; m(x: any) {} }`,
  'constructor overload': `${PRELUDE}export class K { constructor(count: number); constructor(x: any) {} }`,
  'declare function shadows in a block': `${PRELUDE}{ declare function count(): void; g(count) }`,
  'declare function shadows in a function': `${PRELUDE}function h() { g(count); declare function count(): void }`,
  'try block hoisting': `${PRELUDE}try { g(count); function count() { return 1 } } catch {}`,
  'catch block hoisting': `${PRELUDE}try {} catch (e) { g(count); function count() { return 1 } }`,
  'finally block hoisting': `${PRELUDE}try {} finally { g(count); function count() { return 1 } }`,
  // Class decorators run outside the class: its own name is not bound there yet.
  'decorator of a named class expression reads the state': `${PRELUDE}const K = @dec(count) class count { static m() { return count } }`,
  'bare decorator of a named class expression': `${PRELUDE}g(@count class count {})`,
  'member decorator of a named class expression sees the class': `${PRELUDE}const K = class count { @dec(count) m() {} }`,
  'decorator of a named class expression, arrow parameter shadows': `${PRELUDE}const K = @dec((count) => count) class count {}`,
  // A parameter default does not see the body's own names; the parameters it does.
  'parameter default, body var': `${PRELUDE}function f(a = count) { var count = 1; return a }`,
  'parameter default, body function': `${PRELUDE}function f(a = count) { function count() {} return a }`,
  'parameter default closure, body var': `${PRELUDE}function f(a = () => count) { var count = 1; return a }`,
  'arrow parameter default, body var': `${PRELUDE}const f = (a = count) => { var count = 1; return a }`,
  'method parameter default, body var': `${PRELUDE}class K { m(a = count) { var count = 1; return a } }`,
  'destructured parameter default, body var': `${PRELUDE}function f({ a = count }) { var count = 1; return a }`,
  'parameter default, body var read in the body': `${PRELUDE}function f(a = count) { g(count); var count = 1 }`,
  'an earlier parameter shadows a default': `${PRELUDE}function f(count, a = count) { var count2 = 1; return a }`,
}

/**
 * Bindings in namespace / module / enum positions. Plain Mode does not walk
 * those bodies (documented), so these run only in the no-regression script,
 * against main, never in the absolute oracle test.
 */
export const NAMESPACE_BINDINGS: Record<string, string> = {
  'namespace function hoisted after use': 'namespace W {\n@C@\nfunction count() { return 1 }\n}',
  enum: 'namespace W {\nenum count { A };\n@C@\n}',
  'instantiated namespace after use': 'namespace W {\n@C@\nnamespace count { export const x = 1 }\n}',
  'type-only namespace': 'namespace W {\nnamespace count { export type T = 1 };\n@C@\n}',
  'merged namespace export': 'namespace W { export const count = 1 }\nnamespace W {\n@C@\n}',
  'dotted namespace segment': 'namespace W.count {\n@C@\n}',
}

/** The two #5127 reviews' probe programs (each after \`PRELUDE\`), kept as no-regression inputs. */
export const REVIEW_PROBES: string[] = [
  ...[
  // try / catch / finally block bodies: JS routes through walkBody (enterBody), Rust iterates statements directly
  'try { g(count); function count() { return 1 } } catch {}',
  'try {} catch (e) { g(count); function count() { return 1 } }',
  'try {} finally { g(count); function count() { return 1 } }',
  'function h() { try { g(count); function count() { return 1 } } catch {} }',
  'namespace W { try { g(count); function count() { return 1 } } catch {} }',
  // enum in try block vs a same-named outer enum (merged_stack lookup)
  'enum E { count = 1 }\ntry { enum E { B = g(count) } } catch {}',
  '{ enum E { count = 1 } }\nenum E { B = g(count) }',
  'enum E { count = 1 }\n{ enum E { B = g(count) } }',
  // dotted namespace exports attributed to the outer name
  'namespace A.B { export const count = 1 }\nnamespace A { g(count) }',
  'namespace W { export namespace count.Y { export const z = 1 } }\nnamespace W { g(count) }',
  'namespace W.count { export const z = 1 }\nnamespace W { g(count) }',
  'namespace A { export namespace B { export const count = 1 } }\nnamespace A { g(count) }',
  // instantiation rule vs TypeScript
  'namespace W { namespace count { import T = X.T } g(count) }',
  'namespace W { namespace count { ; } g(count) }',
  'namespace W { namespace count { export {} } g(count) }',
  'namespace W { namespace count { declare const z: number } g(count) }',
  'namespace W { namespace count { export import T = X.T } g(count) }',
  'namespace W { namespace count { export declare function z(): void } g(count) }',
  // TS-only bindings that shadow
  'namespace W { import count = X.y; g(count) }',
  'namespace W { declare function count(): void; g(count) }',
  'namespace W { declare const count: number; g(count) }',
  'namespace W { declare class count {} g(count) }',
  // enum scope
  'enum E { A = count }\nenum E { count = 2 }',
  'namespace W { enum E { count = 1 } }\nenum E { B = count }',
  'enum E { A = 1 }\nnamespace E { export const count = 1 }\nenum E { B = count }',
  'enum E { A = 1 }\nnamespace E { export const count = 1 }\nnamespace E { g(count) }',
  'enum count2 { count }\ng(count)',
  // generic descent: things that must stay untouched
  'const o3 = { count: 1, get count() { return 1 }, count() {} }',
  'class K { count = 1; get count() { return 1 }; static count() {}; #count = 2; m() { return this.#count } }',
  'g(<count />, <count.x />, <a count={1} />, <a xlink:count={1} />, <count:x />)',
  'g(<Foo.Bar count={count}>{count}</Foo.Bar>)',
  'label: for (;;) { continue label }',
  'export { count as x }',
  "export * as count from 'x'",
  "import('x').then(m => m.count)",
  'g(new.target, import.meta)',
  'g(o?.count, o?.[count], o.count?.(), count?.())',
  'g(tag`${count}`, String.raw`${count}`)',
  'g(count++, ++count, count--, count += 2, count ||= 3)',
  'interface I { count: typeof count }',
  'type T = { [K in typeof count]: K }',
  'declare let z: typeof count',
  'function f(this: typeof count, a: typeof count): typeof count { return count }',
  'class K<T extends typeof count> implements I<typeof count> {}',
  'g(<T,>(a: T) => a)',
  'g(count satisfies typeof count)',
  'abstract class K { abstract m(a: typeof count): void; [key: string]: any }',
  'class K { constructor(private readonly count: number) { g(count) } }',
  'class K { m() { g(count) } count() {} }',
  'switch (k) { case 1: let count = 1; break; case 2: g(count) }',
  'switch (k) { case 1: g(count); break; case 2: function count() {} }',
  'for (var count2 = count; ;) {}',
  'function h() { for (var count = 0; ;) {} return count }',
  'function h() { for (var count of xs) {} return count }',
  'const fe = function count() { return count }',
  'const ce = class count { static m() { return count } }',
  'g(async () => { for await (const x of count) g(x) })',
  'class K { static { this.x = count } }',
  'class K { static x = count; static { var y = count } }',
  'try { } catch ({ count }) { g(count) }',
  'try { } catch ([a = count]) { g(a) }',
  'g(function* () { yield* count })',
  'using x = count',
  'with (o) {}',
],
  ...[
  'export function fmt(count: number): string\nexport function fmt(x: any) { return String(x) }',
  'export function fmt(count: number, n?: number): string;\nexport function fmt(count: string): string;\nexport function fmt(x: any) { return String(x) }',
  'export declare function fmt(count: number): string',
  'export default function fmt(count: number): string;\nexport default function fmt(x: any) { return String(x) }',
  'function fmt(count: number): string;\nfunction fmt(x: any) { return String(x) }',
  'declare function fmt(count: number): string',
  "declare module 'm' { export function fmt(count: number): string }",
  'namespace W { export function fmt(count: number): string; export function fmt(x: any) { return x } }',
  'export function fmt({ count }: { count: number }): string\nexport function fmt(x: any) { return x }',
  'export function fmt(...count: number[]): string\nexport function fmt(...x: any[]) { return x }',
  'export function fmt(this: Window, count: number): string\nexport function fmt(x: any) { return x }',
  'export abstract class K { abstract m(count: number): void }',
  'export class K { m(count: number): void; m(x: any) {} }',
  'export class K { constructor(count: number); constructor(x: any) {} }',
],
]

/** Imported plain state: the pre-pass gets \`count\` as a known signal. */
export const PRELUDE_IMPORTED = `'use plain';\nimport { count } from './store';\n`

/** The two ways a plain binding reaches a module: declared here, or imported. */
export const MODES: Record<string, { prelude: string; known: string[] | null }> = {
  'local state': { prelude: PRELUDE, known: null },
  'imported state (knownSignals)': { prelude: PRELUDE_IMPORTED, known: ['count'] },
}

/** What \`@J@\` becomes: a read, and expressions that bind the name themselves. */
export const READ_SHAPES: Record<string, string> = {
  read: 'g(count)',
  'named function expression': 'function count() { return count }',
  'named class expression': 'class count { static m() { return count } }',
}

/**
 * The third review's probes: \`KS:\` ones run with imported state
 * (knownSignals), the rest after \`PRELUDE\`.
 */
export const REVIEW_PROBES_3: string[] = [
  ...[
  'KS:g(count)',
  'KS:if (x) { function count() {} }\ng(count)',
  'KS:{ function count() {} }\ng(count)',
  'KS:try { function count() {} } catch {}\ng(count)',
  'KS:switch (k) { case 1: function count() {} }\ng(count)',
  'KS:L: { function count() {} }\ng(count)',
  'KS:export function C() { return <i>{count}</i> }\nif (x) { function count() {} }',
  'KS:function h() { return count }\n{ function count() {} }',
  'KS:class K { static { function count() {} } }\ng(count)',
  'KS:{ function count(a: number): void; function count(a) {} }\ng(count)',
],
  ...[
  'const { a = function count() { return count } } = o',
  'const { a = class count { static m() { return count } } } = o',
  'function f(a = function count() { return count }) { return a }',
  'for (const { a = function count() { return count } } of xs) g(a)',
  'try {} catch ({ a = function count() { return count } }) { g(a) }',
  '({ a = function count() { return count } } = o)',
  '@dec(function count() { return count }) class A {}',
  'class A { @dec(class count { x = count }) m() {} }',
  'class A { static { g(function count() { return count }) } }',
  'class A { accessor x = function count() { return count } }',
  'export function C({ a = class count { static v = count } }) { return <i>{a.v}</i> }',
  'import("x", { with: { f: function count() { return count } } })',
  // same shapes in containers main already walked (listed, wrong on main too)
  'const h = function count() { return count }',
  'g(function count() { return count })',
],
]

// ── Writes: the use oracle ──────────────────────────────────────────────────

/** How an occurrence of the name is used: rewritten read, signal method, write, or plain. */
export type Use = 'call' | 'set' | 'peek' | 'write' | 'for-write' | 'bare'
export type UseTally = Record<Use, number>

const newTally = (): UseTally => ({ call: 0, set: 0, peek: 0, write: 0, 'for-write': 0, bare: 0 })

export interface UseResult {
  /** Uses of the plain binding. */
  state: UseTally
  /** Uses of every OTHER binding of the name (a shadow, an undeclared global). */
  other: UseTally
  invalid: string | null
}

const isAssertion = (n: ts.Node): n is ts.Node & { expression: ts.Expression } =>
  ts.isParenthesizedExpression(n) ||
  ts.isAsExpression(n) ||
  ts.isSatisfiesExpression(n) ||
  ts.isNonNullExpression(n) ||
  ts.isTypeAssertionExpression(n)

/** An array / object literal that is itself a destructuring assignment target. */
function isPatternLiteral(n: ts.Node): boolean {
  return (ts.isArrayLiteralExpression(n) || ts.isObjectLiteralExpression(n)) && writeKind(n) !== null
}

/**
 * Is `node` written — seen through every \`as\` / \`!\` / \`satisfies\` / \`<T>\`
 * and parenthesis: an assignment's left side, a \`++\` / \`--\` operand, a
 * destructuring assignment target, or a for-in / for-of head?
 */
function writeKind(node: ts.Node): 'write' | 'for-write' | null {
  let n = node
  while (isAssertion(n.parent) && n.parent.expression === n) n = n.parent
  const p = n.parent
  const assigns = (k: ts.SyntaxKind): boolean => k >= ts.SyntaxKind.FirstAssignment && k <= ts.SyntaxKind.LastAssignment
  if (ts.isBinaryExpression(p) && p.left === n && assigns(p.operatorToken.kind)) {
    // A default inside a destructuring target (\`[x = 1] = …\`) writes through the pattern.
    return p.operatorToken.kind === ts.SyntaxKind.EqualsToken && isPatternLiteral(p.parent) ? writeKind(p.parent) : 'write'
  }
  const op = ts.isPrefixUnaryExpression(p) || ts.isPostfixUnaryExpression(p) ? p.operator : null
  if (op === ts.SyntaxKind.PlusPlusToken || op === ts.SyntaxKind.MinusMinusToken) return 'write'
  if ((ts.isForInStatement(p) || ts.isForOfStatement(p)) && p.initializer === n) return 'for-write'

  return elementWriteKind(n, p)
}

/** An element of a destructuring assignment target writes as its pattern does. */
function elementWriteKind(n: ts.Node, p: ts.Node): 'write' | 'for-write' | null {
  const literal =
    (ts.isShorthandPropertyAssignment(p) && p.name === n) ||
    (ts.isPropertyAssignment(p) && p.initializer === n) ||
    ts.isSpreadElement(p) ||
    ts.isSpreadAssignment(p)
      ? p.parent
      : ts.isArrayLiteralExpression(p)
        ? p
        : null

  return literal && isPatternLiteral(literal) ? writeKind(literal) : null
}

/** A use of the name, not a property name or a declaration's own name. */
function isReference(id: ts.Identifier): boolean {
  const p = id.parent
  if (ts.isPropertyAccessExpression(p) && p.name === id) return false
  if (ts.isQualifiedName(p) && p.right === id) return false
  if (ts.isShorthandPropertyAssignment(p)) return true

  return !isDeclarationName(id)
}

function useOf(id: ts.Identifier): Use {
  const w = writeKind(id)
  if (w) return w
  const p = id.parent
  if (ts.isCallExpression(p) && p.expression === id && p.arguments.length === 0) return 'call'
  if (ts.isPropertyAccessExpression(p) && p.expression === id && ts.isCallExpression(p.parent) && p.parent.expression === p) {
    if (p.name.text === 'set') return 'set'
    if (p.name.text === 'peek') return 'peek'
  }

  return 'bare'
}

/**
 * Every use of `name` in `code` (parsed as `file` is), split into the plain
 * binding's (its first \`let\` / \`const\` declaration or \`import\`) and every
 * other binding's — the TypeScript checker decides which is which. Run on a
 * source and on the pre-pass's output, it checks both directions without
 * lining occurrences up (a write becomes \`count.set(…)\`, a compound write
 * also reads): the plain binding's writes became \`.set\` calls and its reads
 * \`count()\` calls, while every other binding's uses are exactly as written.
 */
export function resolveUses(code: string, name: string, file = 'c.tsx'): UseResult {
  return usesOf(checkMany([{ code, file }])[0]!, name)
}

/** `resolveUses` for many cases at once, in one program (see `checkMany`). */
export function resolveUsesMany(inputs: readonly OracleInput[], name: string): UseResult[] {
  return checkMany(inputs).map((checked) => usesOf(checked, name))
}

function usesOf({ sf, checker, invalid }: Checked, name: string): UseResult {
  const state = newTally()
  const other = newTally()
  if (invalid !== null) return { state, other, invalid }
  const decl = occurrences(sf, name).find(
    (id) => (ts.isVariableDeclaration(id.parent) || ts.isImportSpecifier(id.parent)) && id.parent.name === id,
  )
  if (!decl) throw new Error(`[oracle] no declaration of the plain binding \`${name}\``)
  const stateSymbol = checker.getSymbolAtLocation(decl)
  const clash = sf.statements.some(
    (st) => (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name?.text === name,
  )
  if (clash) return { state, other, invalid: `redeclares the plain binding \`${name}\`` }
  for (const id of occurrences(sf, name)) {
    if (!isReference(id)) continue
    ;(symbolFor(checker, id) === stateSymbol ? state : other)[useOf(id)]++
  }

  return { state, other, invalid: null }
}

/**
 * Writes to the name through every wrapper TypeScript allows on a target, in
 * expression position (\`@J@\` of a container). \`(<T>x)\` is TypeScript-only:
 * it runs under \`.ts\` (in \`.tsx\` it is JSX).
 */
export const WRITE_SHAPES: Record<string, string> = {
  '= bare (control)': '(count = 1)',
  '= parenthesized': '((count) = 1)',
  '= as': '((count as any) = 1)',
  '= non-null': '(count! = 1)',
  '= satisfies': '((count satisfies number) = 1)',
  '= nested wrappers': '((((count as any)!) satisfies number) = 1)',
  'compound as': '((count as any) += 2)',
  'logical non-null': '(count! ||= 2)',
  'logical satisfies': '((count satisfies number) ??= 3)',
  'postfix as': '((count as any)++)',
  'prefix non-null': '(--count!)',
  'prefix parenthesized': '(++(count))',
  'array destructuring as': '([(count as any)] = [1])',
  'array destructuring default non-null': '([count! = 5] = [])',
  'array rest non-null': '([...count!] = [])',
  'object destructuring satisfies': '({ a: (count satisfies number) } = { a: 1 })',
  'object destructuring default as': '({ a: (count as any) = 2 } = {})',
  'nested destructuring': '({ a: [(count!)] } = { a: [1] })',
}

/** The TypeScript-only assertion form, run under \`.ts\` (no JSX there). */
export const WRITE_SHAPES_TS: Record<string, string> = {
  '= angle assertion': '((<any>count) = 1)',
  'postfix angle assertion': '((<number>count)--)',
  'array destructuring angle assertion': '([(<any>count)] = [1])',
}

/** For-in / for-of heads (statement position): written per iteration, wrapped or not. */
export const FOR_WRITES: Record<string, string> = {
  'for-of bare (control)': 'for (count of xs) {}',
  'for-of as': 'for ((count as any) of xs) {}',
  'for-in non-null': 'for (count! in o) {}',
  'for-of satisfies': 'for ((count satisfies number) of xs) {}',
  'for-of array pattern non-null': 'for ([count!] of xs) {}',
}

/**
 * What is wrong with a pre-pass output, by the use oracle (empty: nothing).
 * Both directions: the plain binding's reads became \`count()\` and its writes
 * \`.set\` calls; every other binding's uses are exactly as written. Writes
 * the pre-pass does not rewrite stay as written: a for-in / for-of head (it
 * warns), and every write to IMPORTED state (read-only; it warns).
 */
export function useProblems(input: UseResult, output: UseResult, imported: boolean): string[] {
  const problems: string[] = []
  const kept = imported ? input.state.write : 0
  const show = (t: UseTally): string => JSON.stringify(t)
  if (show(output.other) !== show(input.other)) problems.push(`another binding's uses changed: ${show(input.other)} → ${show(output.other)}`)
  if (output.state.bare !== 0) problems.push(`${output.state.bare} read(s) of the state left bare`)
  if (output.state.write !== kept) problems.push(`${output.state.write} write(s) to the state left as written (expected ${kept})`)
  if (output.state['for-write'] !== input.state['for-write']) problems.push('a for-in / for-of head changed')
  const sets = input.state.set + input.state.write - kept
  if (output.state.set !== sets) problems.push(`${output.state.set} .set call(s) (expected ${sets})`)

  return problems
}

// ── Destructured props as the tracked binding ────────────────────────────────

/** A module with plain state of another name, so the props rewrite runs. */
export const PROPS_PRELUDE = `'use plain';\nimport { state } from '@pyreon/core/plain';\nlet other = state(0);\n`

/**
 * Component \`Comp\` with \`count\` as a destructured prop — plain, renamed,
 * defaulted, defaulted from another prop, beside a rest, nested, and the body
 * form — and \`@C@\` in its body. The read and write shapes name \`count\`.
 */
export const PROP_BINDINGS: Record<string, string> = {
  'prop: plain': 'export function Comp({ count }) {\n@C@\nreturn null\n}',
  'prop: renamed': 'export function Comp({ total: count }) {\n@C@\nreturn null\n}',
  'prop: defaulted': 'export function Comp({ count = 1 }) {\n@C@\nreturn null\n}',
  'prop: defaulted from another prop': 'export function Comp({ base, count = base }) {\n@C@\nreturn null\n}',
  'prop: defaulted from state': 'export function Comp({ count = other }) {\n@C@\nreturn null\n}',
  'prop: beside a rest': 'export function Comp({ count, ...rest }) {\n@C@\nreturn rest\n}',
  'prop: nested': 'export function Comp({ data: { count } }) {\n@C@\nreturn null\n}',
  'prop: body form': 'export function Comp(props) {\nconst { count } = props;\n@C@\nreturn null\n}',
}

/**
 * Does a container re-bind the body form's \`props\` parameter (a nested
 * \`props\` parameter) where the shape reads the prop? The prop's pasted read
 * names that parameter, so the pattern must be kept there: the props variable
 * of the body form is the source's own and cannot be renamed. A shape that
 * binds \`count\` itself (a named function or class expression) reads no prop.
 */
export const rebindsBodyProps = (binding: string, containerSrc: string, shape: string): boolean =>
  binding === 'prop: body form' && /\bprops\b/.test(containerSrc) && !/\b(?:function|class) count\b/.test(shape)

/**
 * Liveness inputs (second review): a component whose \`count\` prop is read
 * inside a binding of another name — a callback or closure parameter, a block
 * binding, a catch or for-of binding, a nested function's \`var\`, a method
 * parameter, a nested component's prop or local. A read is pasted as
 * \`(props.count ?? (default))\`, so the pattern must be kept exactly when the
 * inner binding re-binds a FREE NAME OF THAT PASTED TEXT (\`moves\`: the outer
 * names the default reads, through other props); a name the default reaches
 * only through another prop (\`a\` in \`{ a, count = a }\`) is not one, and the
 * prop stays live. The props variable is chosen free of every binding in the
 * function and in its enclosing scopes (\`__props\` then), so an inner
 * \`props\` never re-binds it.
 */
export const LIVENESS_PATTERNS: Record<string, { pattern: string; moves: string[] }> = {
  plain: { pattern: '{ count }', moves: [] },
  'default reads another prop': { pattern: '{ a, count = a }', moves: [] },
  'default reads state': { pattern: '{ count = other }', moves: ['other'] },
  'default chain through another prop': { pattern: '{ a = other, count = a }', moves: ['other'] },
  'default reads a prop and state': { pattern: '{ a, count = a + other }', moves: ['other'] },
}

export const LIVENESS_NAMES = ['a', 'other', 'count', 'props']

/** \`@X@\` is the inner binding's name, \`@R@\` a read of \`count\` inside its scope. */
export const LIVENESS_BINDERS: Record<string, string> = {
  'callback parameter': 'const r1 = [1].map((@X@) => [@R@, @X@])',
  'JSX callback parameter': 'const j = <ul>{[1].map((@X@) => <li>{@R@}{@X@}</li>)}</ul>',
  'closure parameter': 'const f = (@X@) => [@R@, @X@]',
  'block const': '{ const @X@ = 1; console.log(@R@, @X@) }',
  'nested block let': 'if (other) { { let @X@ = 1; console.log(@R@, @X@) } }',
  'catch parameter': "try { JSON.parse('x') } catch (@X@) { console.log(@R@, @X@) }",
  'for-of const': 'for (const @X@ of [1]) console.log(@R@, @X@)',
  'nested function var': 'function g2() { var @X@ = 1; return [@R@, @X@] }',
  'method parameter': 'class K { m(@X@) { return [@R@, @X@] } }',
  'nested component prop': 'const Inner = ({ @X@ }) => [@R@, @X@]',
  'nested component local': 'function Inner({ v }) { const @X@ = 1; return [v, @R@, @X@] }',
}

/** Every liveness input: label, source, and whether keeping the pattern is right. */
export function livenessInputs(): Array<{ label: string; src: string; keep: boolean }> {
  const out: Array<{ label: string; src: string; keep: boolean }> = []
  for (const [pname, { pattern, moves }] of Object.entries(LIVENESS_PATTERNS)) {
    for (const [bname, binder] of Object.entries(LIVENESS_BINDERS)) {
      for (const x of LIVENESS_NAMES) {
        const body = binder.replaceAll('@X@', x).replace('@R@', 'count')
        out.push({
          label: `liveness | ${pname} | ${bname} | ${x}`,
          src: `${PROPS_PRELUDE}export function Comp(${pattern}) {\n${body}\nreturn <p>{count}</p>\n}`,
          // The read names the inner binding when it IS \`count\`: nothing pasted there.
          keep: x !== 'count' && moves.includes(x),
        })
        // The same binder enclosing NO read of the prop: a pasted name bound
        // somewhere else in the function never keeps the pattern.
        out.push({
          label: `liveness | ${pname} | ${bname} | ${x} (encloses no read)`,
          src: `${PROPS_PRELUDE}export function Comp(${pattern}) {\n${binder.replaceAll('@X@', x).replace('@R@', '0')}\nreturn <p>{count}</p>\n}`,
          keep: false,
        })
      }
    }
  }

  return out
}

export interface PropUses {
  invalid: string | null
  /** The output still declares the prop (its pattern was kept as written). */
  kept: boolean
  prop: UseTally
  other: UseTally
  /** References to `name` that resolve to nothing — a removed binding. */
  unresolved: number
  /** `props.<key>` / `__props.<key>` / `__props2.<key>` … reads whose `props` is the component's own parameter. */
  propsReads: number
}

/** The props pattern of `Comp`: its first parameter, or the body form's first statement. */
function propsPattern(sf: ts.SourceFile): ts.ObjectBindingPattern | null {
  const comp = sf.statements.find((s): s is ts.FunctionDeclaration => ts.isFunctionDeclaration(s) && s.name?.text === 'Comp')
  if (!comp) return null
  const p0 = comp.parameters[0]?.name
  if (p0 && ts.isObjectBindingPattern(p0)) return p0
  const first = comp.body?.statements[0]
  const d = first && ts.isVariableStatement(first) ? first.declarationList.declarations[0] : undefined

  return d && ts.isObjectBindingPattern(d.name) ? d.name : null
}

function findElement(pattern: ts.ObjectBindingPattern, name: string): ts.BindingElement | undefined {
  for (const el of pattern.elements) {
    if (ts.isIdentifier(el.name) && el.name.text === name) return el
    if (ts.isObjectBindingPattern(el.name)) {
      const inner = findElement(el.name, name)
      if (inner) return inner
    }
  }

  return undefined
}

/** Every use of the destructured prop `name` (key `key`) of `Comp`, split from every other binding of the name. */
export function resolvePropUses(code: string, name: string, key: string, file = 'c.tsx'): PropUses {
  return propUsesOf(checkMany([{ code, file }])[0]!, name, key)
}

/** `resolvePropUses` for many cases at once, in one program (see `checkMany`). */
export function resolvePropUsesMany(inputs: readonly OracleInput[], name: string, key: string): PropUses[] {
  return checkMany(inputs).map((checked) => propUsesOf(checked, name, key))
}

function propUsesOf({ sf, checker, invalid }: Checked, name: string, key: string): PropUses {
  const out: PropUses = { invalid: null, kept: false, prop: newTally(), other: newTally(), unresolved: 0, propsReads: 0 }
  if (invalid !== null) return { ...out, invalid }
  const pattern = propsPattern(sf)
  const el = pattern ? findElement(pattern, name) : undefined
  out.kept = el !== undefined
  const propSymbol = el ? checker.getSymbolAtLocation(el.name) : undefined
  for (const id of occurrences(sf, name)) {
    if (!isReference(id)) continue
    const symbol = symbolFor(checker, id)
    if (symbol === undefined) out.unresolved++
    else (symbol === propSymbol ? out.prop : out.other)[useOf(id)]++
  }
  // A \`props.<key>\` read counts only where \`props\` IS the component's own
  // parameter (a closure parameter named \`props\` makes the same text read
  // something else).
  const comp = sf.statements.find((st): st is ts.FunctionDeclaration => ts.isFunctionDeclaration(st) && st.name?.text === 'Comp')
  const p0 = comp?.parameters[0]?.name
  const paramSymbol = p0 && ts.isIdentifier(p0) ? checker.getSymbolAtLocation(p0) : undefined
  const visit = (n: ts.Node): void => {
    if (ts.isPropertyAccessExpression(n) && n.getText(sf).replace(/^_*props\d*\./, '') === key && /^_*props\d*\./.test(n.getText(sf))) {
      let root: ts.Expression = n
      while (ts.isPropertyAccessExpression(root)) root = root.expression
      if (paramSymbol !== undefined && checker.getSymbolAtLocation(root) === paramSymbol) out.propsReads++
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)

  return out
}

/**
 * What is wrong with an output for a destructured prop (empty: nothing). Both
 * directions: where the pattern is replaced, every read became a \`props.<key>\`
 * read and nothing refers to the removed binding; where it is kept (the prop
 * is written, re-declared with \`var\`, or a pasted name is re-bound), its
 * uses are exactly as written;
 * every other binding of the name is untouched either way.
 */
export function propProblems(input: PropUses, output: PropUses, src: string, allowKeep = false): string[] {
  const problems: string[] = []
  const show = (t: UseTally): string => JSON.stringify(t)
  if (output.unresolved !== input.unresolved) problems.push(`${output.unresolved - input.unresolved} reference(s) to a removed binding`)
  if (show(output.other) !== show(input.other)) problems.push(`another binding's uses changed: ${show(input.other)} → ${show(output.other)}`)
  const writes = input.prop.write + input.prop['for-write']
  const mayKeep = writes > 0 || /\bvar\s+count\b/.test(src) || allowKeep
  if (output.kept) {
    if (!mayKeep) problems.push('kept as written with no write, no var of the name and no re-bound pasted name')
    if (show(output.prop) !== show(input.prop)) problems.push(`kept, but its uses changed: ${show(input.prop)} → ${show(output.prop)}`)
  } else {
    if (writes > 0) problems.push('a written prop was replaced by props reads')
    const reads = input.prop.call + input.prop.bare + input.prop.set + input.prop.peek
    if (output.propsReads < reads) problems.push(`${reads} read(s), ${output.propsReads} props read(s)`)
  }

  return problems
}
