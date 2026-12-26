/**
 * Random programs (`_random-names.ts`) against the TypeScript checker: a use of the
 * component's `item` follows the prop or reads the signal, every other `item` keeps the name that the
 * source says, and both backends write the same valid code.
 *
 * Look at one: `randomProgram(<seed>, 'props.item', false).code`.
 */
import { createRequire } from 'node:module'
import { parseSync } from 'oxc-parser'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { transformJSX_JS } from '../jsx'
import { randomProgram } from './_random-names'
import { resolveReadsMany } from './_scope-oracle'

type NativeTransform = (code: string, filename: string, ssr: boolean, known: string[] | null) => { code: string }
let nativeTransform: NativeTransform | null = null

try {
  nativeTransform = createRequire(import.meta.url)('../../native/pyreon-compiler.node').transformJsx
} catch {
  // The JavaScript backend is checked without the optional addon.
}

const parse = (code: string): ts.SourceFile =>
  ts.createSourceFile('/c.tsx', code, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TSX)

/** Every `save(<number>, <use>)` in the code: the number and the use. */
function eachUse(file: ts.SourceFile, cb: (number: number, use: ts.Node) => void): void {
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.getText(file) === 'save') cb(Number(node.arguments[0]!.getText(file)), node.arguments[1]!)
    ts.forEachChild(node, visit)
  }
  visit(file)
}

/** The numbers of the uses in `code` that stand for the component's `item`; `null` for a program the checker refuses. */
function usesOfItem(codes: string[]): (Set<number> | null)[] {
  return resolveReadsMany(codes.map((code) => ({ code })), 'item').map(({ reads, invalid }, i) => {
    if (invalid !== null) return null
    const file = parse(codes[i]!)
    const isItem = new Set<ts.Node>()
    let k = 0
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node) && node.text === 'item' && reads[k++]) isItem.add(node)
      ts.forEachChild(node, visit)
    }
    visit(file)
    const uses = new Set<number>()
    eachUse(file, (number, use) => {
      const holds = (node: ts.Node): boolean => isItem.has(node) || ts.forEachChild(node, holds) === true
      if (holds(use)) uses.add(number)
    })

    return uses
  })
}

const FROM_PROPS = /props\.item/
const READS_SIGNAL = /\bitem\(\)/

/** Uses that can hand on a signal itself, which stays live: the value of a prop, a child, `item.go()`. */
const HANDS_ON = /^(?:item\.go\(1\)|<.*[ >](?:\w+=)?\{(?:\(\) => )?item\}.*>)$/

/** What is wrong with the compiled program: nothing when every use is what `uses` says. */
function faults(code: string, uses: Set<number>, live: RegExp): string[] {
  const out: string[] = []
  const handsOn = new Set<number>()
  const source = parse(code)
  if (live === READS_SIGNAL) eachUse(source, (number, use) => HANDS_ON.test(use.getText(source)) && handsOn.add(number))
  const js = transformJSX_JS(code, 'random.tsx').code
  if (nativeTransform && nativeTransform(code, 'random.tsx', false, null).code !== js) out.push('the backends differ')
  if (parseSync('random.tsx', js).errors.length > 0) return [...out, 'no valid code']
  const file = parse(js)
  eachUse(file, (number, use) => {
    const follows = live.test(use.getText(file))
    if (follows !== uses.has(number) && (follows || !handsOn.has(number))) out.push(`use ${number} ${follows ? 'takes the value of the component' : 'does not follow'}`)
  })

  return out
}

/** The programs with something wrong in them. */
const wrong = (codes: string[], uses: (Set<number> | null)[], live: RegExp): { code: string; faults: string[] }[] =>
  codes.flatMap((code, i) => {
    const found = uses[i] ? faults(code, uses[i]!, live) : []

    return found.length > 0 ? [{ code, faults: found }] : []
  })

// While coverage is measured, one takes 2 s on a laptop and took 31 s on a machine of GitHub's.
describe('random programs', { timeout: 120_000 }, () => {
  it.each([
    ['a const from the props, uses in plain code', 'props.item', FROM_PROPS, false, 0],
    ['a const from the props, uses in elements', 'props.item', FROM_PROPS, true, 10_000],
    ['a signal, uses in plain code', 'signal(0)', READS_SIGNAL, false, 20_000],
    ['a signal, uses in elements', 'signal(0)', READS_SIGNAL, true, 30_000],
  ] as const)('%s', (_, declared, live, jsx, from) => {
    const programs = Array.from({ length: 300 }, (_unused, i) => randomProgram(from + i, declared, jsx))
    const codes = programs.map((p) => p.code)
    const uses = usesOfItem(codes)
    expect(wrong(codes, uses, live)).toEqual([])
    // The programs do what this test is for: they use the component's `item`, and others of that name.
    const checked = programs.filter((_program, i) => uses[i])
    const all = checked.reduce((n, p) => n + p.uses, 0)
    const ofItem = uses.reduce((n, u) => n + (u?.size ?? 0), 0)
    expect(checked.length).toBeGreaterThan(200)
    expect(ofItem).toBeGreaterThan(500)
    expect(all - ofItem).toBeGreaterThan(500)
  })
})

/** Programs that random ones were shrunk to, or that a reader found. */
const FOUND = {
  'a loop that declares the name': '<button onClick={() => { for (const item of items) save(0, item); save(1, o.item) }}>go</button>',
  'a function that is called at once': '<p>{(() => { if (props.ready) return 1; return save(0, item) })()}</p>',
  'a function with a parameter in an element': '<p>{(item) => save(0, item)}</p>',
  'a function with a parameter in an attribute': '<p title={(item) => save(0, item)}>{(row) => save(1, item)}</p>',
  'a function with a parameter beside a text': '<p>a {(item) => save(0, item)} {save(1, item)}</p>',
  'a function in parentheses that makes an element': '<p>{(function (item) { return save(0, <i>{item.x}</i>) })}</p>',
  'an element in the value of a switch':
    '<p>{(() => { switch (save(0, <i title={item}>{item}</i>)) { case 1: const item = 2; return save(1, item) } })()}</p>',
  'an element in the value of a switch in a handler':
    '<button onClick={() => { switch (save(0, <i>{item}</i>)) { case 1: const item = 2; save(1, item) } }}>go</button>',
  'an enum with the name': '<button onClick={() => { enum item { a = 1 } save(0, item.a) }}>go</button>',
  'an enum with a member of the name': '<button onClick={() => { enum E { item = 1, b = save(0, item) } save(1, item) }}>go</button>',
  'a label with the name': '<button onClick={() => { item: for (;;) { save(0, item); break item } }}>go</button>',
}

describe('found programs', () => {
  it.each(Object.entries(FOUND))('%s', (_, returned) => {
    const code = `export function App(props) { const item = props.item; return ${returned} }`
    const uses = usesOfItem([code])
    expect(uses[0]).not.toBeNull()
    expect(wrong([code], uses, FROM_PROPS)).toEqual([])
  })

  it.each([
    ['new item()', 'new (item())()'],
    ['new item', 'new (item())'],
    ['new item.K(item)', 'new (item()).K(item())'],
    ['new (item.K)()', 'new (item().K)()'],
    ['o.new [item]', 'o.new [item()]'],
    ['o?.new [item]', 'o?.new [item()]'],
    ['...new item()', '...new (item())()'],
    ['[...new item.Rows()]', '[...new (item()).Rows()]'],
    ['[...o.new [item]]', '[...o.new [item()]]'],
  ])('%s with a signal makes what the signal holds', (written, made) => {
    const code = `export function App() { const item = signal(0); return <p title={save(0, ${written})}>{() => save(1, ${written})}</p> }`
    const js = transformJSX_JS(code, 'a.tsx').code
    expect(js.split(`, ${made})`)).toHaveLength(3)
    if (nativeTransform) expect(nativeTransform(code, 'a.tsx', false, null).code).toBe(js)
  })

  it.each([
    ['<C {...new item()} />', 'new (item())()'],
    ['<p {...new item.Rows()} />', 'new (item()).Rows()'],
    ['<p {...o.new [item]} />', 'o.new [item()]'],
  ])('%s with a signal: the spread reads the signal', (element, made) => {
    const code = `export function App() { const item = signal(0); return ${element} }`
    const js = transformJSX_JS(code, 'a.tsx').code
    expect(js).toContain(made)
    expect(parseSync('a.tsx', js).errors).toEqual([])
    if (nativeTransform) expect(nativeTransform(code, 'a.tsx', false, null).code).toBe(js)
  })

  it('an async function in an element stays a function', () => {
    const { code } = transformJSX_JS('export const App = () => <p title={async () => await load()}>{async () => await load()}</p>', 'a.tsx')
    expect(parseSync('a.tsx', code).errors).toEqual([])
    expect(code.split('(async () => await load())()')).toHaveLength(3)
  })
})
