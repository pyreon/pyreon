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

/** The script kind a file is parsed as — the pre-pass's own choice (`.pyreon` is JSX). */
export function kindOf(file: string): ts.ScriptKind {
  if (file.endsWith('.ts')) return ts.ScriptKind.TS
  if (file.endsWith('.jsx') || file.endsWith('.pyreon')) return ts.ScriptKind.JSX
  return ts.ScriptKind.TSX
}

/**
 * Resolve every occurrence of `name` in `code` (a module whose first
 * declaration of `name` is the plain binding), from offset `from` on, parsed
 * as `file` is (a \`.jsx\` file is JavaScript: \`a<b>function f(){}\` is a
 * comparison there, so \`f\` is an expression, not a hoisted declaration).
 */
export function resolveReads(code: string, name: string, from = 0, file = 'c.tsx'): OracleResult {
  const kind = kindOf(file)
  const fileName = kind === ts.ScriptKind.TS ? '/case.ts' : kind === ts.ScriptKind.JSX ? '/case.jsx' : '/case.tsx'
  const host = ts.createCompilerHost(OPTIONS)
  const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.ESNext, true, kind)
  host.getSourceFile = (f) => (f === fileName ? sf : undefined)
  host.fileExists = (f) => f === fileName
  host.readFile = (f) => (f === fileName ? code : undefined)
  const program = ts.createProgram([fileName], OPTIONS, host)
  const syntax = program.getSyntacticDiagnostics(sf)
  if (syntax.length > 0) return { reads: [], invalid: `syntax: ${ts.flattenDiagnosticMessageText(syntax[0]!.messageText, ' ')}` }
  const ambiguous = program.getSemanticDiagnostics(sf).find((d) => AMBIGUOUS.has(d.code))
  if (ambiguous) return { reads: [], invalid: `ambiguous: ${ts.flattenDiagnosticMessageText(ambiguous.messageText, ' ')}` }
  const checker = program.getTypeChecker()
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
    reads: occurrences(sf, name, from).map((id) => !isDeclarationName(id) && checker.getSymbolAtLocation(id) === state),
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
  var: 'function h() {\nvar count = 1;\n@C@\n}',
  let: 'function h() {\nlet count = 1;\n@C@\n}',
  'block const': '{\nconst count = 1;\n@C@\n}',
  class: '{\nclass count {};\n@C@\n}',
  parameter: 'function h(count) {\n@C@\n}',
  'catch parameter': 'try {} catch (count) {\n@C@\n}',
  'for-of binding': 'for (const count of xs) {\n@C@\n}',
  'static block function hoisted after use': 'class W { static {\n@C@\nfunction count() { return 1 }\n} }',
  'block function hoisted after use': '{\n@C@\nfunction count() { return 1 }\n}',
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
