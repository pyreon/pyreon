// NOTHING THAT COMPILED ON MAIN MAY STOP COMPILING: multi-file projects that built before the cross-file module index
// (module-index.ts) and still must, each compiled the way `pyreon-native build` compiles it (one transform per file,
// with its real path and the build's input set) and then EVERY file of it compiled together as ONE Swift module and
// ONE Kotlin package. The table uses only `transform` and its `compiledModules` option, so it runs unchanged against
// the compiler before the index (where `compiledModules` is ignored): every row compiled there, and must here.
//
// The rows are the shapes the index could break if it over-reached:
//   - an export becomes module-visible only when a compiled sibling IMPORTS it (#4968 review): two files exporting or
//     privately declaring one common name (`TITLE`, `styles`, `limit`) that nobody imports stay file-private;
//   - a type from a module the build does not compile is declared once per TYPE (#4949 review), by a file that copies
//     it in: two files importing DIFFERENT types of one shared `types.ts` each keep declaring their own;
//   - a sibling reached through a `tsconfig` path alias, a `.tsx` type home outside the input set, and a lone
//     transform with no input set behave as before.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { canRunKotlinLite, canRunSwift, caseNames, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { transform, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'

const root = mkdtempSync(join(tmpdir(), 'pyreon-cross-file-compat-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

let seq = 0

type Target = 'swift' | 'kotlin'

/** Write `files` and compile `compiled` (default: every `.tsx` file) with that input set; returns code + warnings. */
function build(files: Record<string, string>, compiled?: readonly string[]): Record<Target, { file: string; code: string; warnings: string[] }[]> {
  const dir = join(root, `p${seq++}`)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  const names = compiled ?? Object.keys(files).filter((n) => n.endsWith('.tsx'))
  const compiledModules = names.map((n) => join(dir, n))
  const out = { swift: [], kotlin: [] } as Record<Target, { file: string; code: string; warnings: string[] }[]>
  for (const target of ['swift', 'kotlin'] as const) {
    for (const name of names) {
      const r = transform(files[name]!, { target, filename: join(dir, name), compiledModules })
      out[target].push({ file: name, code: r.code, warnings: r.warnings })
    }
  }

  return out
}

function expectCompiles(built: Record<Target, { code: string }[]>): void {
  const swift = validateSwiftFilesWithStubs(built.swift.map((o) => o.code))
  expect(swift.ok, swift.error).toBe(true)
  const kotlin = validateKotlinFiles(built.kotlin.map((o) => o.code))
  expect(kotlin.ok, kotlin.error).toBe(true)
}

const view = (name: string, read: string): string => `import { Text } from '@pyreon/primitives'

export function ${name}() {
  return <Text>{${read}}</Text>
}
`

const MODELS = `export interface Tag {
  label: string
}

export interface Item {
  title: string
  count: number
}

export const LIMIT = 3
`

const HOOK_TS = (name: string, params: string): string => `import { signal } from '@pyreon/reactivity'
export function ${name}(${params}) {
  const n = signal(${params === '' ? '0' : 'start'})
  return n
}
`

const USE_HOOK = (name: string, spec: string, arg: string): string => `import { Text } from '@pyreon/primitives'
import { ${name} } from '${spec}'
export function App() {
  const n = ${name}(${arg})
  return <Text>{String(n())}</Text>
}
`

/** Every row compiled on main and must compile now, on both targets, as one module. */
const COMPAT: Record<string, { files: Record<string, string>; compiled?: string[] }> = {
  'two files export the same const, nobody imports it': {
    files: {
      'A.tsx': `export const TITLE = 'a'\n${view('A', 'TITLE')}`,
      'B.tsx': `export const TITLE = 'b'\n${view('B', 'TITLE')}`,
    },
  },
  'one file exports a const, another has a private const of that name': {
    files: {
      'A.tsx': `export const TITLE = 'a'\n${view('A', 'TITLE')}`,
      'B.tsx': `const TITLE = 'b'\n${view('B', 'TITLE')}`,
    },
  },
  '`const limit; export { limit }` next to another file\'s `let limit`': {
    files: {
      'A.tsx': `const limit = 3\nexport { limit }\n${view('A', 'String(limit)')}`,
      'B.tsx': `let limit = 5\nlimit = limit + 1\n${view('B', 'String(limit)')}`,
    },
  },
  'common export names (`styles`, `config`) in several files': {
    files: {
      'A.tsx': `export const styles = { gap: 4 }\nexport const config = 'a'\n${view('A', 'config + String(styles.gap)')}`,
      'B.tsx': `export const styles = { gap: 8 }\nexport const config = 'b'\n${view('B', 'config + String(styles.gap)')}`,
    },
  },
  'a shared `types.ts`: each file imports a DIFFERENT type of it': {
    files: {
      'shared/models.ts': MODELS,
      'src/A.tsx': `import type { Tag } from '../shared/models'\nconst t: Tag = { label: 'x' }\n${view('A', 't.label')}`,
      'src/Z.tsx': `import type { Item } from '../shared/models'\nconst i: Item = { title: 'y', count: 2 }\n${view('Z', 'i.title')}`,
    },
    compiled: ['src/A.tsx', 'src/Z.tsx'],
  },
  'a shared `types.ts`: one file imports only a value (an inlined hook) of it, another a type': {
    files: {
      'shared/models.ts': `${MODELS}\nexport function useCount() {\n  const n = signal(0)\n  return n\n}\n`.replace('export interface Tag', "import { signal } from '@pyreon/reactivity'\n\nexport interface Tag"),
      'src/A.tsx': `import { useCount } from '../shared/models'\nimport { Text } from '@pyreon/primitives'\n\nexport function A() {\n  const n = useCount()\n  return <Text>{String(n())}</Text>\n}\n`,
      'src/Z.tsx': `import type { Item } from '../shared/models'\nconst i: Item = { title: 'y', count: 2 }\n${view('Z', 'i.title')}`,
    },
    compiled: ['src/A.tsx', 'src/Z.tsx'],
  },
  'a sibling helper through a tsconfig path alias': {
    files: {
      'tsconfig.json': '{ "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["src/*"] } } }',
      'src/Util.tsx': `export function fmt(n: number): string {\n  return 'n' + String(n)\n}\n`,
      'src/App.tsx': `import { fmt } from '@/Util'\n${view('App', 'fmt(1)')}`,
    },
  },
  // Review of #4994 (finding 1): a `use*` export from a file the build does not compile is a HOOK, inlined; it was read
  // as a component and warned "fails to build". Names that are not framework hooks, both arities, `.ts` and `.tsx`.
  'a zero-parameter hook from a `.ts` module (`useCart()`), inlined': {
    files: {
      'hooks/useCart.ts': HOOK_TS('useCart', ''),
      'App.tsx': USE_HOOK('useCart', './hooks/useCart', ''),
    },
  },
  'a hook with a parameter from a shared `models.ts` (`useItems(n)`), inlined': {
    files: {
      'shared/models.ts': `${MODELS}\n${HOOK_TS('useItems', 'start: number')}`,
      'src/App.tsx': USE_HOOK('useItems', '../shared/models', '2'),
    },
    compiled: ['src/App.tsx'],
  },
  'a zero-parameter hook from a compiled `.tsx` sibling (`useCart()`), inlined': {
    files: {
      'useCart.tsx': HOOK_TS('useCart', ''),
      'App.tsx': USE_HOOK('useCart', './useCart', ''),
    },
  },
  'a hook with a parameter from a compiled `.tsx` sibling (`useItems(n)`), inlined': {
    files: {
      'useItems.tsx': HOOK_TS('useItems', 'start: number'),
      'App.tsx': USE_HOOK('useItems', './useItems', '2'),
    },
  },
  // Finding 4: an UNUSED import does not make the export module-visible.
  'an export imported but never used, next to another file\'s private const of that name': {
    files: {
      'A.tsx': `export const TITLE = 'a'\n${view('A', 'TITLE')}`,
      'B.tsx': `import { TITLE } from './A'\n${view('B', "'b'")}`,
      'C.tsx': `const TITLE = 'c'\n${view('C', 'TITLE')}`,
    },
  },
  // Finding 2: a component signal shadowing a module closure const reads the signal (main emitted it so; the call rule
  // must respect the scope).
  'a component signal shadowing a module closure const of the same name': {
    files: {
      'App.tsx': `import { signal } from '@pyreon/reactivity'\nimport { Text } from '@pyreon/primitives'\nconst label = (): string => 'x'\nexport function App() {\n  const label = signal('a')\n  return <Text>{label()}</Text>\n}\n`,
    },
  },
  'a `.tsx` type home outside the input set': {
    files: {
      'shared/Models.tsx': `export interface Item {\n  title: string\n}\n`,
      'src/App.tsx': `import type { Item } from '../shared/Models'\nconst i: Item = { title: 'y' }\n${view('App', 'i.title')}`,
    },
    compiled: ['src/App.tsx'],
  },
}

// A NAME MEANS WHAT LEXICAL SCOPE SAYS (scope-resolve.ts). A call of a module function (`stamp()`, `fmt()`) keeps its
// call exactly where the innermost binding of the name is that function; any closer binding — a signal, a computed, a
// const, a destructured prop, a callback or loop parameter, a handler's local, a `catch` parameter — is read instead. A
// prop read as `props.fmt` binds nothing. Review round 3 of #4994 found the previous rule (one flat name set per
// component, plus the TYPE maps, which on Swift kept a handler's locals for the rest of the component) losing the call:
// iOS showed the function's debug description, or swiftc failed where main compiled; Android computed a wrong value.
//
// Each row pins the EXACT emitted expressions on both targets (a wrong value compiles, so compiling proves nothing on
// its own) and then compiles every file as one module. A Swift "debug description for a function value" warning fails
// the compile (validate.ts `SILENT_MISCOMPILE_WARNINGS`), so a lost call cannot pass as a warning. `[main: …]` records what
// main's sources do with the row (an A/B run of this table against them); the plain-function corpus fails there in
// `c_closure_const` (a module closure const was not called).
const STAMP = `function stamp(): string {\n  return 'm'\n}\n`
const SCOPE_IMPORTS = `import { computed, signal } from '@pyreon/reactivity'\nimport { Button, For, Stack, Text } from '@pyreon/primitives'\n`
const FMT = `function fmt(): string {\n  return 'f'\n}\n`

interface ScopeRow {
  files: Record<string, string>
  /** Substrings the entry file's emit must contain, per target. */
  swift: string[]
  kotlin: string[]
  /** Substrings it must NOT contain. */
  notSwift?: string[]
  notKotlin?: string[]
}

const app = (body: string): Record<string, string> => ({ 'App.tsx': `${SCOPE_IMPORTS}${STAMP}${body}` })

const SCOPE: Record<string, ScopeRow> = {
  // Regression 1: a handler's own local is visible only inside that handler.
  "a handler's local (arrow handler) does not hide the module function from the JSX [main: correct]": {
    files: app(`export function App() {\n  const onPress = () => {\n    const stamp = 3\n    console.log(stamp)\n  }\n  return <Stack><Button onPress={onPress}>go</Button><Text>{stamp()}</Text></Stack>\n}\n`),
    swift: ['let stamp = 3', 'Text(verbatim: "\\(stamp())")'],
    kotlin: ['val stamp = 3L', 'Text(text = "${stamp()}")'],
  },
  "a handler's local (function declaration handler) does not hide the module function from the JSX [main: correct]": {
    files: app(`export function App() {\n  function onPress() {\n    const stamp = 3\n    console.log(stamp)\n  }\n  return <Stack><Button onPress={onPress}>go</Button><Text>{stamp()}</Text></Stack>\n}\n`),
    swift: ['let stamp = 3', 'Text(verbatim: "\\(stamp())")'],
    kotlin: ['val stamp = 3L', 'Text(text = "${stamp()}")'],
  },
  'a second handler calls the module function a sibling handler shadows [main: correct]': {
    files: app(`export function App() {\n  const out = signal('')\n  function onPress() {\n    const stamp = 3\n    console.log(stamp)\n  }\n  const onOther = () => {\n    out.set(stamp())\n  }\n  return <Stack><Button onPress={onPress}>go</Button><Button onPress={onOther}>o</Button><Text>{out()}</Text></Stack>\n}\n`),
    swift: ['out = stamp()'],
    kotlin: ['out = stamp()'],
  },
  'a helper imported from another file, shadowed in one handler, called in another and in the JSX [main: bare `stamp`, fails to build]': {
    files: {
      'Util.tsx': `export function stamp(): string {\n  return 'm'\n}\n`,
      'App.tsx': `${SCOPE_IMPORTS}import { stamp } from './Util'\nexport function App() {\n  const out = signal('')\n  const onPress = () => {\n    const stamp = 3\n    console.log(stamp)\n  }\n  const onOther = () => {\n    out.set(stamp())\n  }\n  return <Stack><Button onPress={onPress}>go</Button><Button onPress={onOther}>o</Button><Text>{out() + stamp()}</Text></Stack>\n}\n`,
    },
    swift: ['out = stamp()', 'Text(verbatim: "\\(out + stamp())")'],
    kotlin: ['out = stamp()', 'Text(text = "${out + stamp()}")'],
  },
  'a nested block that has ended no longer shadows [main: correct]': {
    files: app(`export function App() {\n  const out = signal('')\n  const onPress = () => {\n    if (out() === '') {\n      const stamp = 'b'\n      out.set(stamp)\n    }\n    out.set(stamp())\n  }\n  return <Stack><Button onPress={onPress}>go</Button><Text>{out()}</Text></Stack>\n}\n`),
    swift: ['out = stamp\n', 'out = stamp()'],
    kotlin: ['out = stamp\n', 'out = stamp()'],
  },
  'a same-named signal in a DIFFERENT component does not shadow [main: the signal is called — swiftc error, Kotlin a wrong value]': {
    files: app(`export function A() {\n  const stamp = signal('s')\n  return <Text>{stamp()}</Text>\n}\nexport function B() {\n  return <Text>{stamp()}</Text>\n}\n`),
    swift: ['Text(verbatim: "\\(stamp)")', 'Text(verbatim: "\\(stamp())")'],
    kotlin: ['Text(text = "${stamp}")', 'Text(text = "${stamp()}")'],
  },
  // Regression 2: `props.fmt` binds nothing; natively the prop is a bare name, so the module function is aliased.
  'a prop read as `props.fmt` next to a call of the module function `fmt()` [main: Kotlin correct, Swift fails to build]': {
    files: { 'App.tsx': `import { Text } from '@pyreon/primitives'\n${FMT}export function Row(props: { fmt: string }) {\n  return <Text>{props.fmt + fmt()}</Text>\n}\n` },
    swift: ['Text(verbatim: "\\(fmt + __pyreonFn_fmt())")', 'private func __pyreonFn_fmt() -> String { fmt() }'],
    kotlin: ['Text(text = "${fmt + fmt()}")'],
    notKotlin: ['__pyreonFn_'],
  },
  'a FUNCTION prop called as `props.fmt()` next to the module function `fmt()` [main: Kotlin calls the prop twice, Swift fails to build]': {
    files: { 'App.tsx': `import { Text } from '@pyreon/primitives'\n${FMT}export function Row(props: { fmt: () => string }) {\n  return <Text>{props.fmt() + fmt()}</Text>\n}\n` },
    swift: ['fmt() + __pyreonFn_fmt()', 'private func __pyreonFn_fmt() -> String { fmt() }'],
    kotlin: ['fmt() + __pyreonFn_fmt()', 'private val __pyreonFn_fmt = ::fmt'],
  },
  'a destructured prop `{ fmt }` is the prop; another component calls the module function [main: the prop is called — swiftc error, Kotlin a wrong value]': {
    files: { 'App.tsx': `import { Text } from '@pyreon/primitives'\n${FMT}export function Row({ fmt }: { fmt: string }) {\n  return <Text>{fmt}</Text>\n}\nexport function Other() {\n  return <Text>{fmt()}</Text>\n}\n` },
    swift: ['Text(verbatim: "\\(fmt)")', 'Text(verbatim: "\\(fmt())")'],
    kotlin: ['Text(text = "${fmt}")', 'Text(text = "${fmt()}")'],
    notSwift: ['__pyreonFn_'],
    notKotlin: ['__pyreonFn_'],
  },
  '`const { fmt } = props` is the prop [main: correct]': {
    files: { 'App.tsx': `import { Text } from '@pyreon/primitives'\n${FMT}export function Row(props: { fmt: string }) {\n  const { fmt } = props\n  return <Text>{fmt}</Text>\n}\n` },
    swift: ['Text(verbatim: "\\(fmt)")'],
    kotlin: ['Text(text = "${fmt}")'],
    notSwift: ['__pyreonFn_'],
    notKotlin: ['__pyreonFn_'],
  },
  'a destructured FUNCTION prop that is called reaches the prop [main: correct]': {
    files: { 'App.tsx': `import { Text } from '@pyreon/primitives'\n${FMT}export function Row({ fmt }: { fmt: () => string }) {\n  return <Text>{fmt()}</Text>\n}\n` },
    swift: ['let fmt: () -> String', 'Text(verbatim: "\\(fmt())")'],
    kotlin: ['fun Row_(fmt: () -> String)', 'Text(text = "${fmt()}")'],
    notSwift: ['__pyreonFn_'],
    notKotlin: ['__pyreonFn_'],
  },
  'a module view helper called in a component whose prop has its name [main: Swift fails to build]': {
    files: { 'App.tsx': `import { Stack, Text } from '@pyreon/primitives'\nconst badge = (s: string) => <Text>{s}</Text>\nexport function Card(props: { badge: string }) {\n  return <Stack><Text>{props.badge}</Text>{badge('x')}</Stack>\n}\n` },
    swift: ['__pyreonFn_badge("x")', '@ViewBuilder private func __pyreonFn_badge(_ a0: String) -> some View { badge(a0) }'],
    kotlin: ['    badge("x")'],
    notKotlin: ['__pyreonFn_'],
  },
  // What must still shadow.
  'a component signal shadows [main: called — swiftc error, Kotlin a wrong value]': {
    files: app(`export function App() {\n  const stamp = signal('s')\n  return <Text>{stamp()}</Text>\n}\n`),
    swift: ['Text(verbatim: "\\(stamp)")'],
    kotlin: ['Text(text = "${stamp}")'],
    notSwift: ['Text(verbatim: "\\(stamp())")'],
    notKotlin: ['Text(text = "${stamp()}")'],
  },
  'a component computed shadows [main: called — swiftc error, Kotlin a wrong value]': {
    files: app(`export function App() {\n  const n = signal(1)\n  const stamp = computed(() => String(n()))\n  return <Text>{stamp()}</Text>\n}\n`),
    swift: ['Text(verbatim: "\\(stamp)")'],
    kotlin: ['Text(text = "${stamp}")'],
    notSwift: ['Text(verbatim: "\\(stamp())")'],
    notKotlin: ['Text(text = "${stamp()}")'],
  },
  'a plain component const shadows (a bare `{stamp}` is not called) [main: called — swiftc error, Kotlin a wrong value]': {
    files: app(`export function App() {\n  const stamp = 'c'\n  return <Text>{stamp}</Text>\n}\n`),
    swift: ['Text(verbatim: "\\(stamp)")'],
    kotlin: ['Text(text = "${stamp}")'],
    notSwift: ['Text(verbatim: "\\(stamp())")'],
    notKotlin: ['Text(text = "${stamp()}")'],
  },
  'a `.map` callback parameter shadows [main: correct]': {
    files: app(`export function App() {\n  const items = signal(['a', 'b'])\n  return <Stack><Text>{items().map((stamp) => stamp + '!').join(',')}</Text><Text>{stamp()}</Text></Stack>\n}\n`),
    swift: ['{ stamp in stamp + "!" }', 'Text(verbatim: "\\(stamp())")'],
    kotlin: ['{ stamp -> stamp + "!" }', 'Text(text = "${stamp()}")'],
  },
  'a `<For>` loop variable shadows [main: called — swiftc error, Kotlin a wrong value]': {
    files: app(`export function App() {\n  const items = signal(['a', 'b'])\n  return <Stack><For each={items()} by={(s) => s}>{(stamp) => <Text>{stamp}</Text>}</For><Text>{stamp()}</Text></Stack>\n}\n`),
    swift: ['{ stamp in\n        Text(verbatim: "\\(stamp)")', 'Text(verbatim: "\\(stamp())")'],
    kotlin: ['{ stamp ->\n        Text(text = "${stamp}")', 'Text(text = "${stamp()}")'],
  },
  'a closure local of a handler (a nested function) is the one called [main: correct]': {
    files: app(`export function App() {\n  const out = signal('')\n  const onPress = () => {\n    const stamp = (): string => 'n'\n    out.set(stamp())\n  }\n  return <Stack><Button onPress={onPress}>go</Button><Text>{out() + stamp()}</Text></Stack>\n}\n`),
    // The nested function's declared return type is the closure's (`{ () -> String in … }`).
    swift: ['let stamp = { () -> String in "n" }', 'out = stamp()', 'Text(verbatim: "\\(out + stamp())")'],
    kotlin: ['val stamp = { "n" }', 'out = stamp()', 'Text(text = "${out + stamp()}")'],
  },
  'a local function of the component is the one called [main: correct]': {
    files: app(`export function App() {\n  function stamp(): string {\n    return 'l'\n  }\n  return <Text>{stamp()}</Text>\n}\n`),
    swift: ['private func stamp() -> String { "l" }', 'Text(verbatim: "\\(stamp())")'],
    kotlin: ['  fun stamp(): String = "l"', 'Text(text = "${stamp()}")'],
  },
  'a name an inlined hook introduces shadows; another component calls the module function [main: called — swiftc error, Kotlin a wrong value]': {
    files: app(`function useStamp() {\n  const stamp = signal('h')\n  return { stamp }\n}\nexport function App() {\n  const { stamp } = useStamp()\n  return <Text>{stamp()}</Text>\n}\nexport function Other() {\n  return <Text>{stamp()}</Text>\n}\n`),
    swift: ['Text(verbatim: "\\(stamp)")', 'Text(verbatim: "\\(stamp())")'],
    kotlin: ['Text(text = "${stamp}")', 'Text(text = "${stamp()}")'],
  },
  'a `catch` parameter shadows inside the catch block only [main: Kotlin passes the module function `::stamp`]': {
    files: app(`export function App() {\n  const out = signal('')\n  const onPress = () => {\n    try {\n      if (out() === 'x') throw new Error('boom')\n      out.set(stamp())\n    } catch (stamp) {\n      out.set(String(stamp))\n    }\n    out.set(out() + stamp())\n  }\n  return <Stack><Button onPress={onPress}>go</Button><Text>{out()}</Text></Stack>\n}\n`),
    swift: ['out = stamp()', 'catch let stamp {', 'out = pyreonErrorString(stamp)', 'out = out + stamp()'],
    kotlin: ['out = stamp()', 'catch (stamp: Exception) {', 'out = pyreonErrorString(stamp)', 'out = out + stamp()'],
    notKotlin: ['::stamp'],
  },
}

describe('a module function name means what lexical scope says (both targets, exact emit, one module)', () => {
  for (const [label, row] of Object.entries(SCOPE)) {
    it(label, () => {
      const built = build(row.files)
      for (const target of ['swift', 'kotlin'] as const) {
        const entry = built[target].find((o) => o.file === 'App.tsx')!
        expect(entry.warnings, target).toEqual([])
        for (const want of row[target]) expect(entry.code, `${target}: ${want}`).toContain(want)
        for (const not of (target === 'swift' ? row.notSwift : row.notKotlin) ?? []) expect(entry.code, `${target}: not ${not}`).not.toContain(not)
      }
      expectCompiles(built)
    })
  }
})

// The same rule in plain functions, RUN: the corpus executes as JavaScript and as the compiled Swift and Kotlin, and
// every case must print the web's value (differential-harness.ts runs plain functions only; component code is pinned
// by its emitted expressions above).
const SCOPE_CORPUS = `function stamp(): string {
  return 'm'
}
const label = (): string => 'L'
export function c_local_closure(): string {
  const stamp = (): string => 'l'
  return stamp()
}
export function c_block_ended(): string {
  let out = ''
  if (out === '') {
    const stamp = 'b'
    out = out + stamp
  }
  return out + stamp()
}
export function c_callback_param(): string {
  return ['a', 'b'].map((stamp) => stamp + '!').join(',') + stamp()
}
export function c_loop_variable(): string {
  let out = ''
  for (const stamp of ['x', 'y']) {
    out = out + stamp
  }
  return out + stamp()
}
export function c_closure_const(): string {
  return label() + stamp()
}
`

describe('a module function name in plain functions: the web value on both targets', () => {
  it('the web values are what the corpus claims', () => {
    expect(runWeb(SCOPE_CORPUS)).toEqual(['l', 'bm', 'a!,b!m', 'xym', 'Lm'])
  })

  it.runIf(canRunSwift())('Swift prints the web values', () => {
    expect(mismatches(caseNames(SCOPE_CORPUS), runWeb(SCOPE_CORPUS), runSwift(SCOPE_CORPUS))).toEqual([])
  }, 600_000)

  it.runIf(canRunKotlinLite())('Kotlin prints the web values', () => {
    expect(mismatches(caseNames(SCOPE_CORPUS), runWeb(SCOPE_CORPUS), runKotlinLite(SCOPE_CORPUS))).toEqual([])
  }, 600_000)
})

describe('cross-file compatibility: what compiled on main still compiles (both targets, one module)', () => {
  for (const [label, { files, compiled }] of Object.entries(COMPAT)) {
    it(label, () => {
      const built = build(files, compiled)
      // A hook row's IMPORTER must also be silent: main named nothing there, and the hook is inlined.
      if (label.includes('hook')) {
        for (const target of ['swift', 'kotlin'] as const) expect(built[target].filter((o) => o.file.endsWith('App.tsx')).flatMap((o) => o.warnings), target).toEqual([])
      }
      expectCompiles(built)
    })
  }

  it('a lone transform (no input set) of a file with exports compiles alone and keeps them file-private', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const r = transform(`export const TITLE = 'a'\n${view('A', 'TITLE')}`, { target })
      expect(r.code).toMatch(target === 'swift' ? /private let TITLE/ : /private val TITLE/)
    }
  })
})

// A `use*` function that RETURNS JSX is a view helper, not a hook: the hook reading (never a component) is decided by
// the body, not the name. Main emitted these as a view (`struct useBanner: View` / `fun useBanner()`) and named the
// function call ("calls a JSX-returning helper as a FUNCTION"); reading every `use*` as a hook dropped the declaration,
// so the call site referenced nothing (swiftc "cannot find 'useBanner' in scope", kotlinc unresolved reference) and
// nothing was said.
const JSX_HELPER_CALL = 'calls a JSX-returning helper as a FUNCTION'

const USE_VIEW: Record<string, { body: string; call: string; compiles: boolean }> = {
  'a zero-parameter `useBanner()` returning JSX [main: compiles, named]': {
    body: `function useBanner() {\n  return <Text>hi</Text>\n}\n`,
    call: 'useBanner()',
    compiles: true,
  },
  'a stateful `useBanner()` returning JSX [main: compiles, named]': {
    body: `function useBanner() {\n  const n = signal(0)\n  return <Button onPress={() => n.set(n() + 1)}>{String(n())}</Button>\n}\n`,
    call: 'useBanner()',
    compiles: true,
  },
  'a conditional-JSX `useMaybe()` [main: compiles, named]': {
    body: `function useMaybe() {\n  const on = signal(true)\n  return on() ? <Text>on</Text> : null\n}\n`,
    call: 'useMaybe()',
    compiles: true,
  },
  // Does not build on main either (the parameter is not a prop), but main SAID so; it must not go silent.
  '`useRow(n)` with a parameter returning JSX [main: named, does not build]': {
    body: `function useRow(n: number) {\n  return <Text>{String(n)}</Text>\n}\n`,
    call: 'useRow(1)',
    compiles: false,
  },
}

describe('a `use*` function returning JSX keeps main\'s view-helper path (both targets)', () => {
  for (const [label, row] of Object.entries(USE_VIEW)) {
    it(label, () => {
      const built = build({ 'App.tsx': `${SCOPE_IMPORTS}${row.body}export function App() {\n  return <Stack>{${row.call}}</Stack>\n}\n` })
      for (const target of ['swift', 'kotlin'] as const) {
        const warnings = built[target].flatMap((o) => o.warnings)
        expect(warnings.some((w) => w.includes(JSX_HELPER_CALL)), `${target}: ${JSX_HELPER_CALL} in ${JSON.stringify(warnings)}`).toBe(true)
        expect(built[target][0]!.code, target).not.toContain('pyreonOptionalText(use')
      }
      if (row.compiles) expectCompiles(built)
    })
  }
})
