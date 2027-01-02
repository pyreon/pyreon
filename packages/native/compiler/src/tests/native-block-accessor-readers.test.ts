import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync } from 'oxc-parser'
import { describe, expect, it } from 'vitest'
import { asyncAccessorWarning, blockAccessorWarning, blockOnValuePropWarning } from '../block-accessor-lift'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

/**
 * Review of #4950: the class is "an arrow that carries `stmts` reaching any reader that takes `body` from a
 * zero-parameter arrow". Every such reader now goes through ONE helper (`accessorBody`), which names an unlifted
 * block (and an `async` accessor) instead of reading the empty-literal sentinel; the lift itself refuses a block
 * that has a path returning nothing. Each shape the review found silent is checked on both targets, and the sources
 * are held to the one-helper rule so a new reader cannot bypass it.
 */
const wrap = (imports: string, body: string): string => `
import { For, Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { ${imports} } from '@pyreon/primitives'
type Item = { id: string; day: string }
export function App() {
  const list = signal<Item[]>([])
  const d = signal('x')
  const v = signal('')
  return (
    <Stack>
      ${body}
    </Stack>
  )
}
`

const NAMED: readonly [string, string, string, string][] = [
  ['a bare `return;` path in `when`', 'Stack, Text', '<Show when={() => { if (list().length === 0) return; return true }}><Text>a</Text></Show>', blockAccessorWarning()],
  ['a path that returns nothing in `when`', 'Stack, Text', '<Show when={() => { if (list().length > 0) return true }}><Text>b</Text></Show>', blockAccessorWarning()],
  ['an `async` `each`', 'Stack, Text', '<For each={async () => { const k = list(); return k }} by={(x) => x.id}>{(x) => <Text>{x.id}</Text>}</For>', asyncAccessorWarning()],
  ['a text child returning JSX on one path', 'Stack, Text', "<Text>{() => { const c = list().length; if (c > 1) return <Text>big</Text>; return 'small' }}</Text>", blockAccessorWarning()],
  ['a `<Field kind="date" min>` block in a `<For>` row', 'Stack, Field', '<For each={list} by={(x) => x.id}>{(x) => <Field kind="date" value={v} min={() => { const m = x.day; return m }} />}</For>', blockAccessorWarning()],
  ['a block text child in a `<For>` row', 'Stack, Text', '<For each={list} by={(x) => x.id}>{(x) => <Text>{() => { const n = x.id.length; return `${n}` }}</Text>}</For>', blockAccessorWarning()],
]

describe('every reader of an accessor names a block it cannot lower', () => {
  for (const [what, imports, body, warning] of NAMED) {
    it(what, () => {
      for (const target of ['swift', 'kotlin'] as const) {
        expect(transform(wrap(imports, body), { target }).warnings, target).toContain(warning)
      }
    })
  }

  it('a `<WebView src>` block at the component level is lifted and compiles', async () => {
    const src = wrap('Stack, WebView', "<WebView grow src={() => { const b = 'https://example.com/'; return b + d() }} />")
    const swift = transform(src, { target: 'swift' })
    const kotlin = transform(src, { target: 'kotlin' })
    expect(swift.code).toContain('PyreonWebView(src: __pyAccessor0')
    expect(kotlin.code).toContain('PyreonWebView(src = __pyAccessor0')
    expect([...swift.warnings, ...kotlin.warnings]).toEqual([])
    const s = validateSwiftWithStubs(swift.code)
    expect(s.ok ? [] : [s.error]).toEqual([])
    const k = await validateKotlin(kotlin.code)
    expect(k.ok ? [] : [k.error]).toEqual([])
  })
})

// The plugins read accessor attributes too (a chart host's `data`, a Flow `<path d>`); they read through the same
// helper (`accessorBody`, exported from `plugin-api`), so an unlifted block is named there as well rather than
// emitted as `"".enumerated()` / `svgPath: ""` with no warning.
const FLOW = (renderer: string): string => `
import { createFlow, Flow, type EdgeComponentProps, type NodeComponentProps } from '@pyreon/flow'
import { Stack } from '@pyreon/primitives'
${renderer}
export function Diagram() {
  const flow = createFlow({
    nodes: [{ id: 'a', type: 'icon', position: { x: 0, y: 0 }, data: { label: 'A' } }],
    edges: [{ id: 'ab', source: 'a', target: 'a', type: 'wire' }],
  })
  return <Flow instance={flow} nodeTypes={{ icon: IconNode }} edgeTypes={{ wire: WireEdge }} />
}
`

const PLUGIN_READERS: readonly [string, string, RegExp][] = [
  [
    'a chart host `data` (charts `chartAttrExpr`)',
    `import { Chart, Line } from '@pyreon/charts'
import { signal } from '@pyreon/reactivity'
interface Row { m: string; a: number }
export function App() {
  const rows = signal<Row[]>([{ m: 'Jan', a: 3 }])
  return <Chart data={() => { const k = rows().filter((r) => r.a > 0); return k }} x="m" height={200}><Line y="a" /></Chart>
}
`,
    /""\.(enumerated|mapIndexed)/,
  ],
  [
    'a Flow custom edge `<path d>`',
    FLOW(`function WireEdge(props: EdgeComponentProps) {
  return <path d={() => { const x = props.sourceX(); return \`M \${x} 0 L 10 10\` }} />
}
function IconNode(props: NodeComponentProps) {
  return <Stack />
}`),
    /CustomEdgePath\(result(: PyreonFlowPathResult\(svgPath: | = pyreonFlowPathResultFromSvg\()""/,
  ],
  [
    'a Flow renderer `<svg>` `<path d>`',
    FLOW(`function WireEdge(props: EdgeComponentProps) {
  return <path d="M 0 0 L 10 10" />
}
function IconNode(props: NodeComponentProps) {
  return <Stack><svg width={24} height={24} viewBox="0 0 24 24"><path d={() => { const s = props.selected() ? 'M 0 0 H 24' : 'M 0 0 H 12'; return s }} /></svg></Stack>
}`),
    /SvgShape\(result(: PyreonFlowPathResult\(svgPath: | = pyreonFlowPathResultFromSvg\()""/,
  ],
]

describe('a plugin reader names a block accessor it cannot lower', () => {
  for (const [what, src, sentinel] of PLUGIN_READERS) {
    it(what, () => {
      for (const target of ['swift', 'kotlin'] as const) {
        const r = transform(src, { target })
        // The emit still carries the empty value; what changed is that it is no longer silent.
        expect(r.code, target).toMatch(sentinel)
        expect(r.warnings.filter((w) => w === blockAccessorWarning()), target).toHaveLength(1)
      }
    })
  }
})

describe('a block arrow on a user component\'s VALUE prop is named on both targets', () => {
  const SRC = `
import { signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
function Label(props: { title: string; hint?: string; onTap: () => void; render: () => string }) {
  return <Text>{props.title}</Text>
}
export function App() {
  const n = signal(1)
  return (
    <Stack>
      <Label title={() => { const k = n() * 2; return \`v\${k}\` }} hint={() => { const h = n(); return \`\${h}\` }} onTap={() => { n.set(2); n.set(3) }} render={() => { const r = n(); return \`\${r}\` }} />
    </Stack>
  )
}
`
  it('names `title` (a value) and an optional `hint`, not the function-typed `render` or the `onTap` handler', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const w = transform(SRC, { target }).warnings
      expect(w, target).toContain(blockOnValuePropWarning('Label', 'title', { kind: 'arrow', params: [], body: { kind: 'literal', value: '' }, stmts: [{ kind: 'return' }] } as never, { kind: 'string' } as never))
      expect(w.filter((x) => x.startsWith('<Label ')).map((x) => x.slice(0, x.indexOf('>') + 1)), target).toEqual(['<Label title>', '<Label hint>'])
      // Kotlin's arrow emit used to name `title` and `hint` an unrelated "multi-statement callback … DROPPED". `render`
      // is a real callback, and its type makes the returning block a function.
      expect(w.filter((x) => x.includes('multi-statement callback')), target).toEqual([])
    }
    expect(transform(SRC, { target: 'kotlin' }).code).toMatch(/render = fun\(\): String \{\n\s+val r = n\n\s+return "\$\{r\}"/)
  })
})

describe('a lifted block over props recomputes on Android when a prop changes', () => {
  const SRC = `
import { For } from '@pyreon/core'
import { Stack, Text } from '@pyreon/primitives'
type Item = { id: string; score: number }
export function List(props: { items: Item[]; min: number }) {
  return (
    <Stack>
      <For each={() => { const k = props.items.filter((x) => x.score > props.min); return k }} by={(x) => x.id}>
        {(x) => <Text>{x.id}</Text>}
      </For>
    </Stack>
  )
}
`
  it('keys the remember on the props the block reads, and compiles', async () => {
    const kotlin = transform(SRC, { target: 'kotlin' }).code
    expect(kotlin).toContain('val __pyAccessor0 by remember(items, min) { derivedStateOf {')
    const k = await validateKotlin(kotlin)
    expect(k.ok ? [] : [k.error]).toEqual([])
  })

  it('a user-written computed over a prop is keyed the same way', () => {
    const src = `
import { computed } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
export function Label(props: { name: string }) {
  const upper = computed(() => props.name.toUpperCase())
  return <Stack><Text>{upper()}</Text></Stack>
}
`
    expect(transform(src, { target: 'kotlin' }).code).toContain('val upper by remember(name) { derivedStateOf {')
  })
})

// ── The one-helper rule, held structurally ──────────────────────────────────────────────────────────────────────
// A reader that takes `.body` of an arrow it has narrowed to zero parameters bypasses `accessorBody` and reads a
// block's empty-literal sentinel as `""` in silence. The scan parses every compiler source and every package's
// `native-plugin` source and flows two facts through the AST, per receiver `K`: `K.kind === 'arrow'` and
// `K.params.length === 0` (spelled `=== 0`, `== 0`, `< 1`, `!K.params.length`, mirrored, or the negation of `> 0`,
// `!== 0`, `>= 1`, a bare `K.params.length`). A test narrows a ternary's or an `if`'s branches, the right of `&&` /
// `||`, and the statements after an `if` whose consequent exits. Where both facts hold, `K.body` and
// `const { body } = K` are bypasses — unless a test on the way reads `K.stmts` (that reader has handled the block).
// Requiring the arrow fact keeps oxc AST nodes and plugin records that merely have `params` and `body` out.
type Node = { type: string; start: number; [k: string]: unknown }
const isNode = (v: unknown): v is Node => v !== null && typeof v === 'object' && typeof (v as Node).type === 'string'

function keyOf(n: unknown): string | undefined {
  if (!isNode(n)) return undefined
  switch (n.type) {
    case 'Identifier':
      return n.name as string
    case 'ThisExpression':
      return 'this'
    case 'ParenthesizedExpression':
    case 'TSNonNullExpression':
    case 'TSAsExpression':
    case 'TSSatisfiesExpression':
      return keyOf(n.expression)
    case 'ChainExpression':
      return keyOf(n.expression)
    case 'MemberExpression': {
      if (n.computed === true) return undefined
      const o = keyOf(n.object)
      return o === undefined ? undefined : `${o}.${(n.property as Node).name as string}`
    }
    default:
      return undefined
  }
}

/** `K` when `n` is `K.params.length`. */
function paramsLengthOf(n: unknown): string | undefined {
  const k = keyOf(n)
  return k?.endsWith('.params.length') === true ? k.slice(0, -'.params.length'.length) : undefined
}

const num = (n: unknown): number | undefined => (isNode(n) && n.type === 'Literal' && typeof n.value === 'number' ? n.value : undefined)

type Fact = 'zero' | 'arrow' | 'stmts'
type Facts = Map<string, Set<Fact>>

function add(out: Facts, k: string, f: Fact): void {
  const s = out.get(k) ?? new Set<Fact>()
  s.add(f)
  out.set(k, s)
}

/** `K` when `n` is `K.kind`. */
function kindOf(n: unknown): string | undefined {
  const k = keyOf(n)
  return k?.endsWith('.kind') === true ? k.slice(0, -'.kind'.length) : undefined
}

/** `K.kind === 'arrow'` (or `!==`): the arrow fact when the comparison is `want`. */
function arrowFact(test: Node, want: boolean, out: Facts): boolean {
  const kindKey = kindOf(test.left) ?? kindOf(test.right)
  const other = kindOf(test.left) === undefined ? test.left : test.right
  if (kindKey === undefined || !isNode(other) || other.type !== 'Literal' || other.value !== 'arrow') return false
  const op = test.operator as string
  if (((op === '===' || op === '==') && want) || ((op === '!==' || op === '!=') && !want)) add(out, kindKey, 'arrow')

  return true
}

const MIRRORED: Record<string, string> = { '<': '>', '>': '<', '<=': '>=', '>=': '<=' }
const ZERO_IF_TRUE: Record<string, number> = { '===': 0, '==': 0, '<': 1, '<=': 0 }
const ZERO_IF_FALSE: Record<string, number> = { '!==': 0, '!=': 0, '>': 0, '>=': 1 }

/** `K.params.length <op> n` (either side): the zero fact when the comparison is `want`. */
function zeroFact(test: Node, want: boolean, out: Facts): void {
  const left = paramsLengthOf(test.left)
  const k = left ?? paramsLengthOf(test.right)
  const n = left === undefined ? num(test.left) : num(test.right)
  const op = left === undefined ? (MIRRORED[test.operator as string] ?? (test.operator as string)) : (test.operator as string)
  if (k === undefined || n === undefined) return
  const table = want ? ZERO_IF_TRUE : ZERO_IF_FALSE
  if (table[op] === n) add(out, k, 'zero')
}

/**
 * What `test` being TRUE (`want`) or FALSE (`!want`) proves about each key: `zero` (`K.params.length === 0`) and
 * `arrow` (`K.kind === 'arrow'`).
 */
function factsWhen(test: unknown, want: boolean, out: Facts = new Map()): Facts {
  if (!isNode(test)) return out
  switch (test.type) {
    case 'ParenthesizedExpression':
    case 'ChainExpression':
      return factsWhen(test.expression, want, out)
    case 'UnaryExpression': {
      if (test.operator !== '!') return out
      const k = paramsLengthOf(test.argument)
      if (k === undefined) return factsWhen(test.argument, !want, out)
      if (want) add(out, k, 'zero')

      return out
    }
    case 'LogicalExpression':
      // `a && b` true ⇒ both true; `a || b` false ⇒ both false.
      if ((test.operator === '&&' && want) || (test.operator === '||' && !want)) {
        factsWhen(test.left, want, out)
        factsWhen(test.right, want, out)
      }

      return out
    case 'MemberExpression': {
      const k = paramsLengthOf(test)
      if (k !== undefined && !want) add(out, k, 'zero')

      return out
    }
    case 'BinaryExpression':
      if (!arrowFact(test, want, out)) zeroFact(test, want, out)

      return out
    default:
      return out
  }
}

/** `scope` refined by `test` being `want`: its facts added, and `stmts` for every key whose `stmts` the test reads. */
function refine(scope: Facts, test: unknown, want: boolean): Facts {
  const out: Facts = new Map([...scope].map(([k, v]) => [k, new Set(v)]))
  for (const [k, fs] of factsWhen(test, want)) for (const f of fs) add(out, k, f)
  for (const k of stmtsReadIn(test)) add(out, k, 'stmts')

  return out
}

/** Every `K` whose `K.stmts` `test` reads. */
function stmtsReadIn(test: unknown): string[] {
  const out: string[] = []
  const visit = (n: unknown): void => {
    if (Array.isArray(n)) return n.forEach(visit)
    if (!isNode(n)) return
    const k = keyOf(n)
    if (n.type === 'MemberExpression' && k?.endsWith('.stmts') === true) out.push(k.slice(0, -'.stmts'.length))
    for (const v of Object.values(n)) if (typeof v === 'object') visit(v)
  }
  visit(test)

  return out
}

/** Both facts hold and no test on the way has looked at the block body (`stmts`). */
const bypassed = (scope: Facts, k: string | undefined): boolean => {
  const fs = k === undefined ? undefined : scope.get(k)
  return fs !== undefined && fs.has('zero') && fs.has('arrow') && !fs.has('stmts')
}

/** A parameter typed as an arrow (`e: Extract<ExprIR, { kind: 'arrow' }>`) carries the arrow fact into the body. */
function typedArrowParams(fn: Node, source: string, scope: Facts): Facts {
  let out = scope
  for (const p of (fn.params as Node[] | undefined) ?? []) {
    const ann = p.typeAnnotation as Node | null | undefined
    if (p.type !== 'Identifier' || !isNode(ann)) continue
    if (!/kind:\s*['"]arrow['"]/.test(source.slice(ann.start, ann.end as number))) continue
    if (out === scope) out = new Map([...scope].map(([k, v]) => [k, new Set(v)]))
    out.set(p.name as string, new Set<Fact>(['arrow']))
  }

  return out
}

const exits = (n: unknown): boolean => {
  if (!isNode(n)) return false
  if (['ReturnStatement', 'ThrowStatement', 'ContinueStatement', 'BreakStatement'].includes(n.type)) return true
  if (n.type === 'BlockStatement') return exits((n.body as unknown[]).at(-1))

  return false
}

/** Source offsets of every bypass in `source`. */
export function zeroParamBodyReads(filename: string, source: string): number[] {
  const program = parseSync(filename, source, { sourceType: 'module', lang: filename.endsWith('x') ? 'tsx' : 'ts' }).program
  const hits: number[] = []
  const statements = (list: unknown[], scope: Facts): void => {
    let s = scope
    for (const st of list) {
      walk(st, s)
      if (isNode(st) && st.type === 'IfStatement' && exits(st.consequent)) s = refine(s, st.test, false)
    }
  }
  /** A `.body` / `{ body }` read of a narrowed receiver. */
  const record = (n: Node, scope: Facts): void => {
    if (n.type === 'MemberExpression' && n.computed !== true && (n.property as Node).name === 'body' && bypassed(scope, keyOf(n.object))) {
      hits.push(n.start)
    }
    const id = n.id as Node | undefined
    if (n.type === 'VariableDeclarator' && id?.type === 'ObjectPattern' && bypassed(scope, keyOf(n.init))) {
      if ((id.properties as Node[]).some((p) => p.type === 'Property' && keyOf(p.key) === 'body')) hits.push(n.start)
    }
  }
  /** The node kinds that narrow (or open a scope); true when `n` was walked here. */
  const narrowing = (n: Node, scope: Facts): boolean => {
    switch (n.type) {
      case 'Program':
      case 'BlockStatement':
      case 'StaticBlock':
        statements(n.body as unknown[], scope)
        return true
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        walk(n.params, scope)
        walk(n.body, typedArrowParams(n, source, scope))
        return true
      case 'SwitchCase':
        walk(n.test, scope)
        statements(n.consequent as unknown[], scope)
        return true
      case 'IfStatement':
      case 'ConditionalExpression':
        walk(n.test, scope)
        walk(n.consequent, refine(scope, n.test, true))
        walk(n.alternate, refine(scope, n.test, false))

        return true
      case 'LogicalExpression':
        walk(n.left, scope)
        walk(n.right, n.operator === '??' ? scope : refine(scope, n.left, n.operator === '&&'))
        return true
      default:
        return false
    }
  }
  const walk = (n: unknown, scope: Facts): void => {
    if (Array.isArray(n)) {
      for (const c of n) walk(c, scope)
      return
    }
    if (!isNode(n) || narrowing(n, scope)) return
    record(n, scope)
    for (const [key, v] of Object.entries(n)) if (key !== 'type' && typeof v === 'object') walk(v, scope)
  }
  walk(program, new Map())

  return hits
}

const REPO = join(dirname(fileURLToPath(import.meta.url)), '../../../../..')

function sourcesUnder(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== 'tests' && entry.name !== 'node_modules' && !entry.name.includes('fixtures')) out.push(...sourcesUnder(p))
    } else if (/\.tsx?$/.test(entry.name) && !/\.(test|spec)\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      out.push(p)
    }
  }

  return out
}

/** The compiler's sources, and every package's plugin (`packages/<cat>/<pkg>/src/native-plugin.ts` and `native-plugin/**`). */
function readerSources(): string[] {
  const files = sourcesUnder(join(REPO, 'packages/native/compiler/src'))
  for (const cat of readdirSync(join(REPO, 'packages'), { withFileTypes: true })) {
    if (!cat.isDirectory()) continue
    for (const pkg of readdirSync(join(REPO, 'packages', cat.name), { withFileTypes: true })) {
      if (!pkg.isDirectory()) continue
      const src = join(REPO, 'packages', cat.name, pkg.name, 'src')
      if (existsSync(join(src, 'native-plugin.ts'))) files.push(join(src, 'native-plugin.ts'))
      if (existsSync(join(src, 'native-plugin'))) files.push(...sourcesUnder(join(src, 'native-plugin')))
    }
  }

  return files
}

describe('no reader takes `.body` of a zero-parameter arrow itself', () => {
  it('the scan sees every spelling of the bypass', () => {
    const bypasses: string[] = [
      'function f(v) { if (v.kind === "arrow" && v.params.length === 0) return v.body; return v }',
      'function f(v) { return v.kind === "arrow" && v.params.length < 1 ? v.body : v }',
      'function f(v) { if (v?.kind !== "arrow") return v; if (v.params.length >= 1) throw new Error(); return v.body }',
      'function f(v) { if (v.kind === "arrow" && !v.params.length) { return v.body } return v }',
      'function f(v) { if (v.kind === "arrow" && v.params.length == 0) { const { body } = v; return body } return v }',
      'function f(a) { let d = a.value; if (d?.kind === "arrow" && d.params.length === 0) d = d.body; return d }',
      'function f(v) { if (v.kind !== "arrow" || v.params.length > 0) return v; return v.body }',
      'function f(v) { return v.kind === "arrow" && 0 === v.params.length && v.body }',
      'function f(v) { if (v.kind !== "arrow") return v; return v.params.length !== 0 ? v : v.body }',
    ]
    bypasses.push("function f(e: Extract<ExprIR, { kind: 'arrow' }>) { if (e.params.length === 0) return e.body }")
    for (const src of bypasses) expect(zeroParamBodyReads('probe.ts', src), src).toHaveLength(1)
    const safe = [
      'function f(v) { if (v.kind === "arrow" && v.params.length === 1) return v.body; return v }',
      'function f(v) { if (v.kind === "arrow" && v.params.length === 0 && (v.stmts === undefined || v.stmts.length === 0)) return v.body }',
      'function f(v) { if (v.kind !== "arrow" || v.params.length !== 0) return v; if (v.stmts !== undefined) return v; return v.body }',
      'function f(v, w) { if (v.kind === "arrow" && w.params.length === 0) return v.body }',
      'function f(v) { if (v.kind === "arrow" && v.params.length > 0) return v.body }',
      'function f(n) { if (n.params.length === 0) return n.body }',
      'function f(v) { if (v.kind !== "arrow") return v; if (v.stmts !== undefined) { return v } if (v.params.length === 0) return v.body }',
    ]
    for (const src of safe) expect(zeroParamBodyReads('probe.ts', src), src).toEqual([])
    // The helper itself is the one sanctioned reader, and the scan sees it.
    const helper = join(REPO, 'packages/native/compiler/src/block-accessor-lift.ts')
    expect(zeroParamBodyReads(helper, readFileSync(helper, 'utf8'))).toHaveLength(1)
  })

  it('every unwrap in the compiler and in every plugin goes through accessorBody', () => {
    const files = readerSources()
    // Guard the walk itself: it must reach the plugins the review named.
    for (const f of ['fundamentals/charts/src/native-plugin/swift-support.ts', 'fundamentals/flow/src/native-plugin/svg.ts']) {
      expect(files).toContain(join(REPO, 'packages', f))
    }
    const offenders = files
      .filter((f) => !f.endsWith('/block-accessor-lift.ts'))
      .flatMap((f) => {
        const source = readFileSync(f, 'utf8')
        return zeroParamBodyReads(f, source).map((at) => `${relative(REPO, f)}:${source.slice(0, at).split('\n').length}`)
      })
    expect(offenders).toEqual([])
  })
})
