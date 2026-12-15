/**
 * JSX in EVERY syntactic container, through both backends.
 *
 * The JS walk descends into every child of every node; the Rust walk used to
 * list the container kinds it entered, and left the JSX of every other one
 * untransformed (parameter and binding-pattern defaults, TS namespace bodies,
 * class decorators, `extends` expressions, `accessor` fields, …). Nothing fell
 * back to the JS backend, so those modules shipped raw JSX on the default
 * (Rust) backend. The Rust walk now descends generically (oxc's exhaustive
 * visitor) and overrides only the node kinds whose semantics it tracks.
 *
 * The matrix: every container below × five JSX shapes (static element, element
 * with a signal-reading child, component with a reactive prop, fragment, a
 * conditional child that lowers to `_cond`) × client / SSR / Plain Mode × the
 * container at module level, in a component body, and inside a JSX child's
 * IIFE. For each case both backends must emit the same bytes, and the JSX must
 * be LOWERED — the output contains the lowering the same shape gets in a plain
 * call-argument position, and holds exactly as many JSX nodes as that baseline
 * (parsed, so a `<` inside a string never counts).
 *
 * Completeness: the containers' AST ancestry is computed by parsing them, and
 * every ESTree node kind oxc-parser declares (`visitorKeys`) that has a value
 * child must be either an ancestor of the JSX in some container or listed in
 * `NOT_A_CONTAINER` with the reason. A node kind added upstream fails the
 * completeness test until it is classified here.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync, visitorKeys } from 'oxc-parser'
import { transformJSX_JS } from '../jsx'
import { transformPlain } from '../plain'

type NativeTransform = (code: string, filename: string, ssr: boolean, known: string[] | null) => { code: string }
type NativePlain = (code: string, filename: string, known: string[] | null) => { code: string } | null

let nativeTransform: NativeTransform | null = null
let nativePlain: NativePlain | null = null

try {
  const here = dirname(fileURLToPath(import.meta.url))
  const native = createRequire(import.meta.url)(join(here, '..', '..', 'native', 'pyreon-compiler.node')) as {
    transformJsx: NativeTransform
    transformPlain?: NativePlain
  }
  nativeTransform = native.transformJsx
  nativePlain = native.transformPlain ?? null
} catch {
  // JS-only run: the lowering checks still run on the JS backend.
}

// Printed so a run's log states which backends the matrix exercised.
// oxlint-disable-next-line no-console
console.info(`[container-walk-parity] backends: JS${nativeTransform ? ' + Rust (native binary loaded)' : ' only (native binary NOT loaded)'}`)

/** `@J@` marks where the JSX shape goes; every container places it exactly once. */
type Container = {
  name: string
  src: string
  /** Only valid at module level (exports, namespaces, `export =`, `declare`). */
  moduleOnly?: true
}

const CONTAINERS: Container[] = [
  // ── statements ──
  { name: 'expression statement', src: '@J@' },
  { name: 'block', src: '{ const v = @J@ }' },
  { name: 'if test / consequent / alternate', src: 'if (@J@) {}' },
  { name: 'if consequent', src: 'if (a) g(@J@)' },
  { name: 'if alternate', src: 'if (a) {} else g(@J@)' },
  { name: 'while test', src: 'while (@J@) break' },
  { name: 'while body', src: 'while (a) { g(@J@); break }' },
  { name: 'do-while body', src: 'do { g(@J@) } while (a)' },
  { name: 'do-while test', src: 'do {} while (@J@)' },
  { name: 'for init', src: 'for (let i = @J@; i; ) break' },
  { name: 'for init pattern default', src: 'for (let { i = @J@ } = o; i; ) break' },
  { name: 'for test', src: 'for (; @J@; ) break' },
  { name: 'for update', src: 'for (;; g(@J@)) break' },
  { name: 'for body', src: 'for (;;) { g(@J@); break }' },
  { name: 'for-in left pattern default', src: 'for (const { q = @J@ } in o) g(q)' },
  { name: 'for-in right', src: 'for (const q in g(@J@)) g(q)' },
  { name: 'for-in body', src: 'for (const q in o) g(@J@)' },
  { name: 'for-of left pattern default', src: 'for (const { q = @J@ } of xs) g(q)' },
  { name: 'for-of left array pattern default', src: 'for (const [q = @J@] of xs) g(q)' },
  { name: 'for-of left assignment target default', src: 'for ({ q = @J@ } of xs) g(q)' },
  { name: 'for-of right', src: 'for (const q of [@J@]) g(q)' },
  { name: 'for-await body', src: 'async function f() { for await (const q of xs) g(@J@) }' },
  { name: 'labeled', src: 'out: { g(@J@) }' },
  { name: 'switch discriminant', src: 'switch (@J@) {}' },
  { name: 'switch case test', src: 'switch (k) { case @J@: break }' },
  { name: 'switch case consequent', src: 'switch (k) { case 1: g(@J@) }' },
  { name: 'try block', src: 'try { g(@J@) } catch {}' },
  { name: 'catch body', src: 'try { g() } catch (e) { g(@J@) }' },
  { name: 'catch param pattern default', src: 'try { g() } catch ({ m = @J@ }) { g(m) }' },
  { name: 'finally', src: 'try { g() } finally { g(@J@) }' },
  { name: 'throw', src: 'function f() { throw @J@ }' },
  { name: 'return', src: 'function f() { return @J@ }' },
  { name: 'variable declarator init', src: 'const v = @J@' },
  { name: 'object pattern default', src: 'const { a = @J@ } = o' },
  { name: 'object pattern computed key', src: 'const { [@J@]: a } = o' },
  { name: 'nested object pattern default', src: 'const { a: { b = @J@ } } = o' },
  { name: 'array pattern default', src: 'const [a = @J@] = xs' },
  { name: 'array pattern rest default', src: 'const [...[a = @J@]] = xs' },
  { name: 'object pattern rest (in params)', src: 'const f = ({ ...r }, s = @J@) => s' },
  // ── functions ──
  { name: 'arrow concise body', src: 'const f = () => @J@' },
  { name: 'arrow block body', src: 'const f = () => { return @J@ }' },
  { name: 'arrow param default', src: 'const f = (a = @J@) => a' },
  { name: 'arrow destructured param default', src: 'const f = ({ a = @J@ }) => a' },
  { name: 'arrow array param default', src: 'const f = ([a = @J@]) => a' },
  { name: 'arrow rest param default', src: 'const f = (...[a = @J@]) => a' },
  { name: 'callback arrow param default', src: 'xs.map((x = @J@) => x)' },
  { name: 'component destructured prop default', src: 'const Card = ({ icon = @J@ }) => icon' },
  { name: 'component props default object', src: 'const Card = (props = { icon: @J@ }) => props.icon' },
  { name: 'function declaration body', src: 'function f() { return @J@ }' },
  { name: 'function declaration param default', src: 'function f(a = @J@) { return a }' },
  { name: 'capitalized function prop default', src: 'function Card({ icon = @J@ }) { return icon }' },
  { name: 'function expression body', src: 'const f = function () { return @J@ }' },
  { name: 'function expression param default', src: 'const f = function (a = @J@) { return a }' },
  { name: 'async arrow await', src: 'const f = async () => await @J@' },
  { name: 'generator yield', src: 'function* g() { yield @J@ }' },
  { name: 'generator yield*', src: 'function* g() { yield* [@J@] }' },
  // ── classes ──
  { name: 'class method body', src: 'class K { r() { return @J@ } }' },
  { name: 'class method param default', src: 'class K { r(a = @J@) { return a } }' },
  { name: 'class method decorator', src: 'class K { @dec(@J@) r() {} }' },
  { name: 'class method computed key', src: 'class K { [@J@]() {} }' },
  { name: 'class method parameter decorator', src: 'class K { r(@dec(@J@) a) { return a } }' },
  { name: 'class method parameter decorator (array pattern)', src: 'class K { r(@dec(@J@) [a]) { return a } }' },
  { name: 'class method parameter decorator (object pattern)', src: 'class K { r(@dec(@J@) { a }) { return a } }' },
  { name: 'class method parameter decorator (defaulted)', src: 'class K { r(@dec(@J@) a = 1) { return a } }' },
  { name: 'class method parameter decorator (rest)', src: 'class K { r(@dec(@J@) ...a) { return a } }' },
  { name: 'class constructor param default', src: 'class K { constructor(a = @J@) { this.a = a } }' },
  { name: 'class TS parameter property default', src: 'class K { constructor(public a = @J@) {} }' },
  { name: 'class TS parameter property decorator', src: 'class K { constructor(@dec(@J@) public a) {} }' },
  { name: 'class getter', src: 'class K { get v() { return @J@ } }' },
  { name: 'class static block', src: 'class K { static { g(@J@) } }' },
  { name: 'class property', src: 'class K { el = @J@ }' },
  { name: 'class property decorator', src: 'class K { @dec(@J@) el = 1 }' },
  { name: 'class property computed key', src: 'class K { [@J@] = 1 }' },
  { name: 'class private field', src: 'class K { #el = @J@ }' },
  { name: 'class accessor field', src: 'class K { accessor el = @J@ }' },
  { name: 'class accessor decorator', src: 'class K { @dec(@J@) accessor el = 1 }' },
  { name: 'class accessor computed key', src: 'class K { accessor [@J@] = 1 }' },
  { name: 'class extends expression', src: 'class K extends mk(@J@) {}' },
  { name: 'class decorator', src: '@dec(@J@) class K {}' },
  { name: 'class expression extends', src: 'const K = class extends mk(@J@) {}' },
  { name: 'class expression decorator', src: 'const K = @dec(@J@) class {}' },
  { name: 'abstract class method', src: 'abstract class K { r() { return @J@ } }' },
  { name: 'abstract property decorator', src: 'abstract class K { @dec(@J@) abstract el: number }' },
  { name: 'abstract accessor decorator', src: 'abstract class K { @dec(@J@) abstract accessor el: number }' },
  { name: 'abstract method computed key', src: 'abstract class K { abstract [@J@](): void }' },
  { name: 'method overload signature param default', src: 'class K { r(a = @J@): void; r(a) { return a } }' },
  // ── expressions ──
  { name: 'call argument', src: 'g(@J@)' },
  { name: 'call callee', src: '(@J@)()' },
  { name: 'spread argument', src: 'g(...[@J@])' },
  { name: 'new argument', src: 'new X(@J@)' },
  { name: 'new callee', src: 'new (mk(@J@))()' },
  { name: 'optional call argument', src: 'a?.(@J@)' },
  { name: 'optional computed member', src: 'a?.[@J@]' },
  { name: 'member object', src: '(@J@).x' },
  { name: 'computed member property', src: 'a[@J@]' },
  { name: 'array element', src: 'const v = [@J@]' },
  { name: 'object property value', src: 'const v = { k: @J@ }' },
  { name: 'object computed key', src: 'const v = { [@J@]: 1 }' },
  { name: 'object method body', src: 'const v = { r() { return @J@ } }' },
  { name: 'object method param default', src: 'const v = { r(a = @J@) { return a } }' },
  { name: 'object getter', src: 'const v = { get r() { return @J@ } }' },
  { name: 'object spread', src: 'const v = { ...[@J@] }' },
  { name: 'conditional test', src: 'const v = @J@ ? 1 : 2' },
  { name: 'conditional branch', src: 'const v = c ? @J@ : null' },
  { name: 'logical', src: 'const v = c && @J@' },
  { name: 'binary', src: 'const v = 1 + @J@' },
  { name: 'unary', src: 'const v = void @J@' },
  { name: 'update argument member', src: 'a[g(@J@)]++' },
  { name: 'assignment right', src: 'let v; v = @J@' },
  { name: 'logical assignment', src: 'let v; v ||= @J@' },
  { name: 'assignment left member', src: 'a[g(@J@)] = 1' },
  { name: 'assignment pattern default', src: 'let a; ({ a = @J@ } = o)' },
  { name: 'assignment array pattern default', src: 'let a; [a = @J@] = xs' },
  { name: 'assignment rest target member', src: 'let a; [...a[g(@J@)]] = xs' },
  { name: 'sequence', src: 'const v = (g(), @J@)' },
  { name: 'parenthesized', src: 'const v = (@J@)' },
  { name: 'template literal', src: 'const v = `${@J@}`' },
  { name: 'tagged template tag', src: 'const v = mk(@J@)`x`' },
  { name: 'tagged template quasi', src: 'const v = tag`${@J@}`' },
  { name: 'dynamic import source', src: 'const v = import(g(@J@))' },
  { name: 'dynamic import options', src: 'const v = import("x", { with: g(@J@) })' },
  { name: 'private in', src: 'class K { #p; static t(o) { return #p in g(@J@) } }' },
  { name: 'iife', src: 'const v = (() => @J@)()' },
  // ── TypeScript expressions and declarations ──
  { name: 'as', src: 'const v = @J@ as unknown' },
  { name: 'satisfies', src: 'const v = @J@ satisfies unknown' },
  { name: 'non-null', src: 'const v = (g(@J@))!' },
  { name: 'instantiation expression', src: 'const v = mk(@J@)<string>' },
  { name: 'enum member initializer', src: 'enum E { A = g(@J@) }' },
  { name: 'TS namespace body', src: 'namespace N { export const C = () => @J@ }', moduleOnly: true },
  { name: 'TS nested namespace', src: 'namespace A.B { export const C = () => @J@ }', moduleOnly: true },
  { name: 'TS module body', src: 'module M { export const C = () => @J@ }', moduleOnly: true },
  { name: 'TS namespace function', src: 'export namespace N { export function C() { return @J@ } }', moduleOnly: true },
  { name: 'declare global body', src: 'declare global { var w: number }\nexport const C = () => @J@', moduleOnly: true },
  { name: 'export =', src: 'export = @J@', moduleOnly: true },
  // ── module ──
  { name: 'export const', src: 'export const C = @J@', moduleOnly: true },
  { name: 'export function', src: 'export function C(a = @J@) { return a }', moduleOnly: true },
  { name: 'export class', src: 'export class K { accessor el = @J@ }', moduleOnly: true },
  { name: 'export default expression', src: 'export default @J@', moduleOnly: true },
  { name: 'export default arrow', src: 'export default (a = @J@) => a', moduleOnly: true },
  { name: 'export default function', src: 'export default function (a = @J@) { return a }', moduleOnly: true },
  { name: 'export default class', src: 'export default class extends mk(@J@) {}', moduleOnly: true },
  { name: 'decorated export class', src: '@dec(@J@) export class K {}', moduleOnly: true },
]

/**
 * ESTree kinds with a value child that are deliberately not containers here,
 * with the reason. Every other kind must be an ancestor of the JSX in some
 * container above (computed, not declared).
 */
const NOT_A_CONTAINER: Record<string, string> = {
  // Names, labels and literals only — no expression child.
  BreakStatement: 'label only',
  ContinueStatement: 'label only',
  MetaProperty: 'identifiers only',
  ExportAllDeclaration: 'module specifier strings only',
  ExportSpecifier: 'names only',
  ImportAttribute: 'string literals only',
  ImportDeclaration: 'specifiers and a string only',
  ImportDefaultSpecifier: 'names only',
  ImportNamespaceSpecifier: 'names only',
  ImportSpecifier: 'names only',
  TSExternalModuleReference: 'string literal only',
  TSImportEqualsDeclaration: 'entity names only',
  TSNamespaceExportDeclaration: 'a name only',
  TSTypeAliasDeclaration: 'a name and a type',
  TSQualifiedName: 'entity names only',
  // `TemplateLiteral.quasis` hold no expressions; its `expressions` are covered.
  // Not parseable in a `.tsx` module.
  WithStatement: 'a syntax error in a module (strict mode)',
  TSTypeAssertion: '`<T>x` is JSX syntax in a .tsx file',
  V8IntrinsicExpression: 'needs the V8 intrinsics parser option',
  TSDeclareFunction: 'an ambient declaration: parameter initializers are a parse error there',
  // JSX's own parts: lowered by the JSX transform itself, covered by the JSX
  // suites (native-equivalence, fuzz-equivalence); a function or class inside
  // an attribute or child is reached through the jsx-child position below.
  JSXAttribute: 'part of JSX',
  JSXClosingElement: 'part of JSX',
  JSXElement: 'part of JSX',
  JSXExpressionContainer: 'part of JSX',
  JSXFragment: 'part of JSX',
  JSXMemberExpression: 'part of JSX',
  JSXNamespacedName: 'part of JSX',
  JSXOpeningElement: 'part of JSX',
  JSXSpreadAttribute: 'part of JSX',
  JSXSpreadChild: 'part of JSX',
  // Type-level: erased, never a runtime value (the JS walk skips type keys).
  TSArrayType: 'type',
  TSCallSignatureDeclaration: 'type',
  TSClassImplements: 'type (`implements` is a type-only key)',
  TSConditionalType: 'type',
  TSConstructSignatureDeclaration: 'type',
  TSConstructorType: 'type',
  TSFunctionType: 'type',
  TSImportType: 'type',
  TSIndexSignature: 'type',
  TSIndexedAccessType: 'type',
  TSInferType: 'type',
  TSInterfaceBody: 'type',
  TSInterfaceDeclaration: 'type',
  TSInterfaceHeritage: 'type',
  TSIntersectionType: 'type',
  TSLiteralType: 'type',
  TSMappedType: 'type',
  TSMethodSignature: 'type',
  TSNamedTupleMember: 'type',
  TSPropertySignature: 'type',
  TSTemplateLiteralType: 'type',
  TSTupleType: 'type',
  TSTypeLiteral: 'type',
  TSTypeParameter: 'type',
  TSTypeParameterDeclaration: 'type',
  TSTypeParameterInstantiation: 'type',
  TSTypePredicate: 'type',
  TSTypeQuery: 'type',
  TSTypeReference: 'type',
  TSUnionType: 'type',
}

/** The JS walk's type-only child keys (jsx.ts `TYPE_ONLY_CHILD_KEYS`). */
const TYPE_ONLY_KEYS = new Set([
  'typeAnnotation',
  'typeArguments',
  'typeParameters',
  'returnType',
  'superTypeArguments',
  'superTypeParameters',
  'implements',
  'predicate',
])

const SHAPES: Record<string, { jsx: string; plain: string }> = {
  'static element': { jsx: '<p class="s">x</p>', plain: '<p class="s">x</p>' },
  'signal-reading child': { jsx: '<p>{count()}</p>', plain: '<p>{count}</p>' },
  'component with reactive prop': { jsx: '<Comp v={count()} />', plain: '<Comp v={count} />' },
  fragment: { jsx: '<><i>a</i>{count()}</>', plain: '<><i>a</i>{count}</>' },
  'conditional (_cond)': {
    jsx: '<div><b />{on() ? <i>a</i> : <u>b</u>}</div>',
    plain: '<div><b />{on ? <i>a</i> : <u>b</u>}</div>',
  },
}

type Mode = 'client' | 'ssr' | 'plain'
const MODES: Mode[] = ['client', 'ssr', 'plain']

const PRELUDE: Record<Mode, string> = {
  client: `import { signal } from '@pyreon/reactivity';\nconst count = signal(0);\nconst on = signal(true);\n`,
  ssr: `import { signal } from '@pyreon/reactivity';\nconst count = signal(0);\nconst on = signal(true);\n`,
  plain: `'use plain';\nimport { state } from '@pyreon/core/plain';\nlet count = state(0);\nlet on = state(true);\n`,
}

type Position = 'module' | 'component body' | 'jsx child'
const POSITIONS: Position[] = ['module', 'component body', 'jsx child']

function place(container: string, position: Position): string {
  if (position === 'module') return container
  if (position === 'component body') return `export function Host() {\n${container}\nreturn null\n}`
  return `export const Host = () => <section>{(() => {\n${container}\nreturn null\n})()}</section>`
}

/** The baseline: the same shape as a plain call argument, its lowering bracketed. */
const BASELINE = 'g(/*<R*/@J@/*R>*/)'

function source(mode: Mode, shape: string, container: string, position: Position): string {
  const jsx = mode === 'plain' ? SHAPES[shape]!.plain : SHAPES[shape]!.jsx
  return PRELUDE[mode] + place(container, position).replace('@J@', jsx)
}

/** The JS Plain Mode pre-pass (the oracle) — shared by both JSX backends. */
function prepass(src: string): string {
  const plained = transformPlain(src, 'c.tsx')
  if (!plained) throw new Error('[test] not a Plain Mode module')
  return plained.code
}

function compileJs(src: string, mode: Mode): string {
  if (mode === 'plain') return transformJSX_JS(prepass(src), 'c.tsx').code
  return transformJSX_JS(src, 'c.tsx', { ssr: mode === 'ssr' }).code
}

/**
 * The Rust JSX backend. In Plain Mode it reads the JS pre-pass output, so the
 * comparison isolates the JSX walk; the native pre-pass has its own check below.
 */
function compileRs(src: string, mode: Mode): string | null {
  if (!nativeTransform) return null
  if (mode === 'plain') return nativeTransform(prepass(src), 'c.tsx', false, null).code
  return nativeTransform(src, 'c.tsx', mode === 'ssr', null).code
}

/** Parse `code` (must be clean) and count its JSX nodes. */
function jsxNodeCount(code: string): number {
  const { program, errors } = parseSync('out.tsx', code)
  if (errors.length > 0) throw new Error(`output does not parse: ${errors[0]!.message}\n${code}`)
  let n = 0
  const visit = (node: unknown): void => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const c of node) visit(c)
      return
    }
    const t = (node as { type?: unknown }).type
    if (t === 'JSXElement' || t === 'JSXFragment') n++
    for (const v of Object.values(node)) if (v && typeof v === 'object') visit(v)
  }
  visit(program)

  return n
}

type Baseline = { lowerings: string[]; jsxCount: number }
const baselineCache = new Map<string, Baseline>()

function lowerBaseline(src: string, mode: Mode): { lowering: string; jsxCount: number } {
  const out = compileJs(src, mode)
  const m = /\/\*<R\*\/([\s\S]*?)\/\*R>\*\//.exec(out)
  if (!m) throw new Error(`[test] baseline markers lost:\n${out}`)

  return { lowering: m[1]!, jsxCount: jsxNodeCount(out) }
}

/**
 * The lowering(s) a shape gets as a plain call argument, and that output's JSX
 * node count. In Plain Mode a read the PRE-PASS leaves bare (it does not enter
 * every container either — see the pre-pass check below) is auto-called by the
 * JSX pass instead, so the bare-read lowering is accepted too: either way the
 * JSX is lowered.
 */
function baseline(mode: Mode, shape: string, position: Position): Baseline {
  const key = `${mode}|${shape}|${position}`
  const hit = baselineCache.get(key)
  if (hit) return hit
  const main = lowerBaseline(source(mode, shape, BASELINE, position), mode)
  const lowerings = [main.lowering]
  if (mode === 'plain') {
    const bare = PRELUDE.client + place(BASELINE, position).replace('@J@', SHAPES[shape]!.plain)
    lowerings.push(lowerBaseline(bare, 'client').lowering)
  }
  const entry = { lowerings, jsxCount: main.jsxCount }
  baselineCache.set(key, entry)

  return entry
}

/** Every failure of one container, across shapes × modes. */
function check(container: Container, position: Position): string[] {
  const failures: string[] = []
  for (const mode of MODES) {
    for (const shape of Object.keys(SHAPES)) {
      const src = source(mode, shape, container.src, position)
      const tag = `${mode} · ${shape}`
      let js: string
      try {
        js = compileJs(src, mode)
      } catch (e) {
        failures.push(`${tag}: JS threw ${String(e).slice(0, 200)}`)
        continue
      }
      const rs = compileRs(src, mode)
      if (rs !== null && rs !== js) {
        failures.push(`${tag}: JS and Rust differ\n--- JS\n${js}\n--- Rust\n${rs}`)
        continue
      }
      const base = baseline(mode, shape, position)
      for (const [backend, out] of [['JS', js], ['Rust', rs]] as const) {
        if (out === null) continue
        if (!base.lowerings.some((l) => out.includes(l))) {
          failures.push(`${tag}: ${backend} output lacks the lowering ${base.lowerings.join(' | ')}\n${out}`)
          break
        }
        const count = jsxNodeCount(out)
        if (count !== base.jsxCount) {
          failures.push(`${tag}: ${backend} output has ${count} JSX nodes, the baseline ${base.jsxCount}\n${out}`)
          break
        }
      }
    }
  }

  return failures
}

describe('JSX in every syntactic container — both backends lower it, byte-identically', () => {
  it('every container source parses cleanly', () => {
    for (const c of CONTAINERS) {
      const src = source('client', 'static element', c.src, 'module')
      expect(parseSync('c.tsx', src).errors, c.name).toEqual([])
    }
  })

  for (const position of POSITIONS) {
    describe(position, () => {
      for (const c of CONTAINERS) {
        if (c.moduleOnly && position !== 'module') continue
        it(c.name, () => {
          const failures = check(c, position)
          expect(failures, failures.join('\n\n')).toEqual([])
        })
      }
    })
  }
})

/**
 * Signal registrations are lexically scoped. A `const s = signal()` declared
 * inside a container is auto-called there and NOT after it: a same-named
 * reference after the container lowers exactly as if no signal existed (the JS
 * walk once kept a `namespace` body's registration alive for the rest of the
 * module). `@S@` declares, `@IN@` uses inside.
 */
const SCOPE_CONTAINERS: (Container & { callback?: true })[] = [
  { name: 'block', src: '{ @S@; @IN@ }' },
  { name: 'labeled block', src: 'l: { @S@; @IN@ }' },
  { name: 'if block', src: 'if (c) { @S@; @IN@ }' },
  { name: 'function body', src: 'function f() { @S@; @IN@ }' },
  { name: 'component body', src: 'function Inner() { @S@; return <p>{s}</p> }' },
  { name: 'arrow body', src: 'const f = () => { @S@; @IN@ }' },
  { name: 'callback body', src: 'xs.forEach(() => { @S@; @IN@ })', callback: true },
  { name: 'class method body', src: 'class K { m() { @S@; @IN@ } }' },
  { name: 'class static block', src: 'class K { static { @S@; @IN@ } }' },
  { name: 'object method body', src: 'const o = { m() { @S@; @IN@ } }' },
  { name: 'switch case', src: 'switch (k) { case 1: @S@; @IN@ }' },
  { name: 'for head', src: 'for (const s = signal(0); ; ) { @IN@; break }' },
  { name: 'for body', src: 'for (;;) { @S@; @IN@; break }' },
  { name: 'for-of body', src: 'for (const q of xs) { @S@; @IN@ }' },
  { name: 'while body', src: 'while (c) { @S@; @IN@ }' },
  { name: 'try block', src: 'try { @S@; @IN@ } catch {}' },
  { name: 'catch body', src: 'try {} catch { @S@; @IN@ }' },
  { name: 'finally body', src: 'try {} finally { @S@; @IN@ }' },
  { name: 'namespace body', src: 'namespace N { @S@; @IN@ }', moduleOnly: true },
  { name: 'exported namespace body', src: 'export namespace N { @S@; @IN@ }', moduleOnly: true },
  { name: 'nested namespace body', src: 'namespace A.B { @S@; @IN@ }', moduleOnly: true },
  { name: 'module body', src: 'module M { @S@; @IN@ }', moduleOnly: true },
]

function scopeSource(c: string, position: 'module' | 'component body'): string {
  const body = c.replace('@S@', 'const s = signal(0)').replace('@IN@', 'g(<p>{s}</p>)')
  const out = '/*<O*/<div>{s}</div>/*O>*/'
  if (position === 'module') {return `import { signal } from '@pyreon/reactivity';
${body}
export const Out = () => ${out}
`}

  return `import { signal } from '@pyreon/reactivity';
export function Host() {
${body}
return ${out}
}
`
}

const outerLowering = (code: string): string => /\/\*<O\*\/([\s\S]*?)\/\*O>\*\//.exec(code)?.[1] ?? `<markers lost>\n${code}`

describe('signal registrations end with their container — both backends', () => {
  for (const position of ['module', 'component body'] as const) {
    describe(position, () => {
      for (const c of SCOPE_CONTAINERS) {
        if (c.moduleOnly && position !== 'module') continue
        it(c.name, () => {
          for (const ssr of [false, true]) {
            const src = scopeSource(c.src, position)
            const js = transformJSX_JS(src, 'c.tsx', { ssr }).code
            if (nativeTransform) expect(nativeTransform(src, 'c.tsx', ssr, null).code, `ssr=${ssr}`).toBe(js)
            // The outer `{s}` lowers as with no signal declared at all.
            const none = transformJSX_JS(scopeSource('', position), 'c.tsx', { ssr }).code
            expect(outerLowering(js), `ssr=${ssr}`).toBe(outerLowering(none))
            // Inside, it is the signal (a callback body tracks no signals).
            if (!c.callback) expect(js, `ssr=${ssr}`).toContain(ssr ? '{() => s()}' : '_bindText(s, ')
          }
        })
      }
    })
  }
})

/**
 * The Plain Mode PRE-PASS (plain.ts / plain.rs) walks with its own enumerated
 * container list, separate from the JSX walk. On these containers the two
 * pre-passes disagree about rewriting a read (`count` → `count()`); left for a
 * follow-up because it is a Plain Mode semantics question, not a JSX-lowering
 * one. Each entry pins a minimal reproduction and BOTH outputs. By the
 * dialect's first law ("a read is a read: mentioning a binding yields its
 * VALUE, everywhere") the side that leaves `count` bare is the wrong one.
 * Fixing a divergence fails this test until its entry is removed.
 */
const PREPASS_HEADER = `import { signal } from '@pyreon/reactivity'\n\nconst count = signal(0);\n`

const KNOWN_PREPASS_DIVERGENCE: { container: string; wrong: 'JS' | 'Rust'; input: string; js: string; rust: string }[] = [
  {
    container: 'class TS parameter property default',
    wrong: 'JS',
    input: 'class K { constructor(public a = <p>{count}</p>) {} }',
    js: 'class K { constructor(public a = <p>{count}</p>) {} }',
    rust: 'class K { constructor(public a = <p>{count()}</p>) {} }',
  },
  {
    container: 'export function',
    wrong: 'JS',
    input: 'export function C(a = <p>{count}</p>) { return a }',
    js: 'export function C(a = <p>{count}</p>) { return a }',
    rust: 'export function C(a = <p>{count()}</p>) { return a }',
  },
  {
    container: 'class accessor computed key',
    wrong: 'Rust',
    input: 'class K { accessor [g(count)] = 1 }',
    js: 'class K { accessor [g(count())] = 1 }',
    rust: 'class K { accessor [g(count)] = 1 }',
  },
  {
    container: 'private in',
    wrong: 'Rust',
    input: 'class K { #p; static t(o) { return #p in g(count) } }',
    js: 'class K { #p; static t(o) { return #p in g(count()) } }',
    rust: 'class K { #p; static t(o) { return #p in g(count) } }',
  },
]

describe('Plain Mode pre-pass — native ≡ JS per container', () => {
  it('diverges on exactly the recorded containers', () => {
    if (!nativePlain) return
    const diverging = new Set<string>()
    for (const c of CONTAINERS) {
      for (const position of POSITIONS) {
        if (c.moduleOnly && position !== 'module') continue
        for (const shape of Object.keys(SHAPES)) {
          const src = source('plain', shape, c.src, position)
          if (nativePlain(src, 'c.tsx', null)?.code !== prepass(src)) diverging.add(c.name)
        }
      }
    }
    expect([...diverging].sort()).toEqual(KNOWN_PREPASS_DIVERGENCE.map((d) => d.container).sort())
  })

  for (const d of KNOWN_PREPASS_DIVERGENCE) {
    it(`reproduction: ${d.container} (${d.wrong} leaves the read bare)`, () => {
      const src = `'use plain';\nimport { state } from '@pyreon/core/plain';\nlet count = state(0);\n${d.input}`
      expect(prepass(src)).toBe(PREPASS_HEADER + d.js)
      if (nativePlain) expect(nativePlain(src, 'c.tsx', null)?.code).toBe(PREPASS_HEADER + d.rust)
    })
  }
})

describe('container matrix completeness', () => {
  /** Every ESTree kind that is an ancestor of the placed JSX in some container. */
  function coveredKinds(): Set<string> {
    const covered = new Set<string>()
    for (const c of CONTAINERS) {
      const src = source('client', 'static element', c.src, 'module')
      const at = src.indexOf('<p class="s">')
      const { program } = parseSync('c.tsx', src)
      const path: string[] = []
      const visit = (node: unknown): boolean => {
        if (!node || typeof node !== 'object') return false
        if (Array.isArray(node)) return node.some(visit)
        const n = node as { type?: string; start?: number; end?: number }
        if (typeof n.type !== 'string') return false
        if (n.type === 'JSXElement' && n.start === at) {
          for (const k of path) covered.add(k)
          return true
        }
        path.push(n.type)
        const found = Object.entries(node).some(([k, v]) => !TYPE_ONLY_KEYS.has(k) && v && typeof v === 'object' && visit(v))
        path.pop()

        return found
      }
      expect(visit(program), `${c.name}: the JSX was not found in the parsed source`).toBe(true)
    }

    return covered
  }

  it('every ESTree kind with a value child is a covered container or classified', () => {
    const covered = coveredKinds()
    const unclassified: string[] = []
    for (const [kind, keys] of Object.entries(visitorKeys as Record<string, readonly string[]>)) {
      if (!keys.some((k) => !TYPE_ONLY_KEYS.has(k))) continue
      if (covered.has(kind) || kind in NOT_A_CONTAINER) continue
      unclassified.push(kind)
    }
    expect(unclassified, 'add a container for each kind, or a NOT_A_CONTAINER entry with the reason').toEqual([])
  })

  it('NOT_A_CONTAINER holds no stale or covered kinds', () => {
    const covered = coveredKinds()
    const keys = visitorKeys as Record<string, readonly string[]>
    const stale = Object.keys(NOT_A_CONTAINER).filter((k) => !(k in keys) || (covered.has(k) && !k.startsWith('JSX')))
    expect(stale).toEqual([])
  })

  it('the native binary is present wherever the job says it builds one', () => {
    if (process.env.PYREON_REQUIRE_NATIVE_COMPILER) {
      expect(nativeTransform).not.toBeNull()
      expect(nativePlain).not.toBeNull()
    }
  })
})
