// A construct that cannot lower is an error only where the emit for THAT target reaches it (#5162, review of #5282).
//
// The parse is target-blind: its IR still holds `<Web>`, both escape hatches and helpers nothing calls, which the
// emitters drop. Deciding there made code that built and ran on main an error. Each refusal is now recorded by the
// parse and raised by `raiseReachedRefusals` (refusals.ts) per target, before the emit: a read inside `<Web>` never
// refuses, a read inside `<NativeAndroid>` refuses only the Kotlin compile (and `<NativeIOS>` only the Swift one), and a
// helper that cannot lower refuses only when the emitted code calls it; otherwise it is left out with a warning.
//
// Every case is compiled with swiftc (stubs) and kotlinc: "builds" means the emitted code compiles, not just "no error".
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createModuleIndex } from '../module-index'
import { transformOrRefusal, validateKotlinFiles, validateSwiftFilesWithStubs, type Refusable } from './first-party-plugins'

const root = mkdtempSync(join(tmpdir(), 'pyreon-refusal-reachability-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

type Target = 'swift' | 'kotlin'
const TARGETS: readonly Target[] = ['swift', 'kotlin']
let seq = 0

/** Every `.tsx` in `files` compiled for `target` with one module index; `App.tsx`'s result and the compiled verdict. */
function build(files: Record<string, string>, target: Target): { app: Refusable; compile: string } {
  const dir = join(root, `p${seq++}`)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  const tsx = Object.keys(files).filter((n) => n.endsWith('.tsx'))
  const moduleIndex = createModuleIndex({ compiledModules: tsx.map((n) => join(dir, n)) })
  const out = tsx.map((name) => [name, transformOrRefusal(files[name]!, { target, filename: join(dir, name), moduleIndex })] as const)
  const app = out.find(([n]) => n === 'src/App.tsx')![1]
  const refused = out.filter(([, o]) => o.refused !== undefined).map(([n]) => n)
  if (refused.length > 0) return { app, compile: `refused in ${refused.join(', ')}` }
  const codes = out.map(([, o]) => o.code)
  const v = target === 'swift' ? validateSwiftFilesWithStubs(codes) : validateKotlinFiles(codes)

  return { app, compile: v.ok ? '' : String(v.error) }
}

/** `App.tsx` builds for `target`: not refused, and the emitted code compiles. */
function expectBuilds(files: Record<string, string>, target: Target): Refusable {
  const { app, compile } = build(files, target)
  expect(app.refused, target).toBeUndefined()
  expect(compile, target).toBe('')

  return app
}

function expectRefused(files: Record<string, string>, target: Target, message: RegExp): void {
  const { app } = build(files, target)
  expect(app.refused, target).toMatch(message)
}

const OTHER: Record<Target, Target> = { swift: 'kotlin', kotlin: 'swift' }
const HATCH: Record<Target, string> = { swift: 'NativeIOS', kotlin: 'NativeAndroid' }

// ── must-fix 1: a declined declaration, and an unreachable import, read only inside an escape hatch ────────────────

const RX = (view: string) => ({
  'src/App.tsx': `import { signal } from '@pyreon/reactivity'
import { rx } from '@pyreon/rx'
import { Stack, Text, Web, NativeIOS, NativeAndroid } from '@pyreon/primitives'
export function App() {
  const nums = signal([1, 2, 3])
  const r = rx.combine(nums, nums)
  return <Stack>${view}<Text>n</Text></Stack>
}
`,
})

const READ_R = '<Text>{String(r())}</Text>'
const DECLINED = /^\[Pyreon\] `r` is read in App, but its declaration/

describe('a declined declaration read only inside an escape hatch', () => {
  it('inside `<Web>`: builds on both targets, the decline a warning', () => {
    for (const target of TARGETS) {
      const app = expectBuilds(RX(`<Web>${READ_R}</Web>`), target)
      expect(app.warnings.join('\n'), target).toContain('rx.combine is not yet lowered to native')
    }
  })

  it.each(TARGETS)('inside the %s escape hatch: refused for that target, built for the other', (target) => {
    const files = RX(`<${HATCH[target]}>${READ_R}</${HATCH[target]}>`)
    expectRefused(files, target, DECLINED)
    expectBuilds(files, OTHER[target])
  })

  it('outside any escape hatch: refused on both targets', () => {
    for (const target of TARGETS) expectRefused(RX(READ_R), target, DECLINED)
  })
})

const ALIASED = (view: string) => ({
  'src/util.tsx': 'export function shout(s: string): string { return s.toUpperCase() }\n',
  'src/App.tsx': `import { Stack, Text, Web, NativeIOS, NativeAndroid } from '@pyreon/primitives'
import { shout as yell } from './util'
export function App() {
  return <Stack>${view}<Text>n</Text></Stack>
}
`,
})

const READ_YELL = "<Text>{yell('x')}</Text>"
const UNREACHABLE = /^\[Pyreon\] `yell` is read here, and nothing declares it natively/

describe('an import nothing declares natively, read only inside an escape hatch', () => {
  it('inside `<Web>`: builds on both targets', () => {
    for (const target of TARGETS) expectBuilds(ALIASED(`<Web>${READ_YELL}</Web>`), target)
  })

  it.each(TARGETS)('inside the %s escape hatch: refused for that target, built for the other', (target) => {
    const files = ALIASED(`<${HATCH[target]}>${READ_YELL}</${HATCH[target]}>`)
    expectRefused(files, target, UNREACHABLE)
    expectBuilds(files, OTHER[target])
  })
})

// ── must-fix 2 and the should-fix: a plain helper that calls a hook, or a function a plugin lowers only as a
// declaration ─────────────────────────────────────────────────────────────────────────────────────────────────────

const HTTP = `import { createHttp } from '@pyreon/http'
import { useQuery } from '@pyreon/query'
import { useStorage } from '@pyreon/storage'
import { signal } from '@pyreon/reactivity'
import { rx } from '@pyreon/rx'
import { Stack, Text, Button, Web, NativeIOS, NativeAndroid } from '@pyreon/primitives'
type Item = { id: number }
const api = createHttp({ baseUrl: 'https://api.example.com' })
const items = api.endpoint<'GET /items', (raw: unknown) => Item[]>('GET /items')
const tail = api.endpoint('GET /logs/:room/tail', { responseType: 'stream' })
const nums = signal([1, 2, 3])
`

const app = (decl: string, view: string) => ({ 'src/App.tsx': `${HTTP}${decl}\nexport function App() { return <Stack>${view}<Text>a</Text></Stack> }\n` })

const HELPERS = {
  'a hook, function form': ['function loadItems(): number { return useQuery<Item[]>(() => items.query()).data()?.length ?? 0 }', '<Text>{String(loadItems())}</Text>', /`useQuery\(…\)` is called in `loadItems`, a plain function/],
  'a hook, arrow form': ["const pref = (k: string): string => useStorage(k, 'x')()", "<Text>{pref('k')}</Text>", /`useStorage\(…\)` is called in `pref`, a plain function/],
  'a hook in a nested closure': ['function makeLoader(): () => number { return () => useQuery<Item[]>(() => items.query()).data()?.length ?? 0 }', '<Text>{String(makeLoader()())}</Text>', /`useQuery\(…\)` is called in `makeLoader`, a plain function/],
  // The reviewer's shape: a call the rx plugin claims only as a declaration, emitted as written in a plain function.
  'a plugin declaration (`rx`)': ['function label(): string { const r = rx.filter(); return String(r()) }', '<Text>{label()}</Text>', /`rx` \(from @pyreon\/rx\) is called in `label`, a plain function/],
} as const

describe('a plain helper that cannot lower', () => {
  it.each(Object.entries(HELPERS))('%s: nothing calls it, so it builds on both targets, left out with a warning', (_label, [decl]) => {
    const name = /(?:function|const) (\w+)/.exec(decl)![1]!
    for (const target of TARGETS) {
      const built = expectBuilds(app(decl, ''), target)
      expect(built.code, target).not.toMatch(new RegExp(`\\b(?:func|fun|let|val) ${name}\\b`))
      expect(built.warnings.join('\n'), target).toContain(`\`${name}\` is left out of the ${target === 'swift' ? 'iOS' : 'Android'} build`)
    }
  })

  it.each(Object.entries(HELPERS))('%s: called only inside `<Web>`, it builds on both targets', (_label, [decl, view]) => {
    for (const target of TARGETS) expectBuilds(app(decl, `<Web>${view}</Web>`), target)
  })

  it.each(Object.entries(HELPERS))('%s: called by the emitted view, it is refused on both targets', (_label, [decl, view, message]) => {
    for (const target of TARGETS) expectRefused(app(decl, view), target, message)
  })

  it.each(TARGETS)('called only inside the %s escape hatch: refused for that target, built for the other', (target) => {
    const [decl, view, message] = HELPERS['a hook, function form']
    const files = app(decl, `<${HATCH[target]}>${view}</${HATCH[target]}>`)
    expectRefused(files, target, message)
    expectBuilds(files, OTHER[target])
  })

  it('the same calls in a `use*` hook lower, and compile', () => {
    const decl = `function useLabel(): string {
  const r = rx.filter(nums, (x) => x > 1)
  return String(r().length)
}
`
    for (const target of TARGETS) {
      expectBuilds({ 'src/App.tsx': `${HTTP}${decl}export function App() {\n  const l = useLabel()\n  return <Stack><Text>{l}</Text></Stack>\n}\n` }, target)
    }
  })
})

// ── must-fix 3: an endpoint call that cannot build its request ────────────────────────────────────────────────────────

const STREAM = /^\[Pyreon\] `tail\(…\)` cannot build its request on iOS\/Android/
const CALL_TAIL = "<Button onPress={() => { tail({ params: { room: 'x' } }) }}>x</Button>"

describe('an endpoint call that cannot build its request', () => {
  it('in a closure nothing calls (the golden query-09 shape): builds on both targets', () => {
    for (const target of TARGETS) {
      const built = expectBuilds(app("const loose = () => tail({ params: { room: 'x' } })", ''), target)
      expect(built.warnings.join('\n'), target).toContain('`loose` is left out of the')
    }
  })

  it('in a `<Web>` button handler: builds on both targets', () => {
    for (const target of TARGETS) expectBuilds(app('', `<Web>${CALL_TAIL}</Web>`), target)
  })

  it.each(TARGETS)('in the %s escape hatch: refused for that target, built for the other', (target) => {
    const files = app('', `<${HATCH[target]}>${CALL_TAIL}</${HATCH[target]}>`)
    expectRefused(files, target, STREAM)
    expectBuilds(files, OTHER[target])
  })

  it('in an emitted handler, or in a closure the view calls: refused on both targets', () => {
    for (const target of TARGETS) {
      expectRefused(app('', CALL_TAIL), target, STREAM)
      expectRefused(app("const loose = () => tail({ params: { room: 'x' } })", '<Button onPress={() => loose()}>x</Button>'), target, STREAM)
    }
  })
})

// ── the same refusals across files: decided by what the IMPORTING file's emit reads, never by the import alone ─────────

const EXPORTS = {
  'a helper that calls a hook, no return type': ['export function loadItems() { return useQuery<Item[]>(() => items.query()) }', 'loadItems', '<Text>{String(loadItems().data()?.length ?? 0)}</Text>', /`useQuery\(…\)` is called in `loadItems`, a plain function/],
  'a helper that calls a hook, typed': ['export function loadItems(): number { return useQuery<Item[]>(() => items.query()).data()?.length ?? 0 }', 'loadItems', '<Text>{String(loadItems())}</Text>', /`useQuery\(…\)` is called in `loadItems`, a plain function/],
  'a module const holding a refused endpoint call': ["export const loose = () => tail({ params: { room: 'x' } })", 'loose', '<Button onPress={() => { loose() }}>x</Button>', STREAM],
} as const

const across = ([decl, name]: readonly [string, string, string, RegExp], view: string, imported = `${name}, Row`) => ({
  'src/helpers.tsx': `${HTTP}export function Row() { return <Text>row</Text> }\n${decl}\n`,
  'src/App.tsx': `import { Button, NativeAndroid, NativeIOS, Stack, Text, Web } from '@pyreon/primitives'
import { ${imported} } from './helpers'
export function App() { return <Stack>${view}<Row /><Text>n</Text></Stack> }
`,
})

describe('a refused declaration another file imports', () => {
  it.each(Object.entries(EXPORTS))('%s: read only inside `<Web>`, it builds on both targets', (_label, shape) => {
    for (const target of TARGETS) expectBuilds(across(shape, `<Web>${shape[2]}</Web>`), target)
  })

  it.each(Object.entries(EXPORTS))('%s: imported and never used, or exported and never imported, it builds on both targets', (_label, shape) => {
    for (const target of TARGETS) {
      expectBuilds(across(shape, ''), target)
      expectBuilds(across(shape, '', 'Row'), target)
    }
  })

  it.each(Object.entries(EXPORTS))('%s: read only inside one platform escape hatch, it is refused for that target and builds for the other', (_label, shape) => {
    for (const target of TARGETS) {
      const files = across(shape, `<${HATCH[target]}>${shape[2]}</${HATCH[target]}>`)
      expectRefused(files, target, shape[3])
      expectBuilds(files, OTHER[target])
    }
  })

  it.each(Object.entries(EXPORTS))('%s: read by the emitted view, the importing file is refused, naming the import', (_label, shape) => {
    for (const target of TARGETS) {
      const { app: importer, compile } = build(across(shape, shape[2]), target)
      expect(importer.refused, target).toMatch(shape[3])
      expect(importer.refused, target).toContain(`\`${shape[1]}\` is imported from './helpers'`)
      expect(compile, target).toBe('refused in src/App.tsx')
    }
  })

  it('through a helper of a third file, and through an import that file cannot reach: refused only where read', () => {
    const shape = EXPORTS['a helper that calls a hook, typed']
    const chains = {
      hook: { ...across(shape, ''), 'src/mid.tsx': "import { loadItems } from './helpers'\nexport function total(n: number): number { return loadItems() + n }\n" },
      alias: { ...across(shape, ''), 'src/util.tsx': 'export function twice(n: number): number { return n * 2 }\n', 'src/mid.tsx': "import { twice as double } from './util'\nexport function total(n: number): number { return double(n) }\n" },
    }
    const reads = '<Text>{String(total(1))}</Text>'
    const importer = (view: string) => `import { Stack, Text, Web } from '@pyreon/primitives'\nimport { total } from './mid'\nexport function App() { return <Stack>${view}<Text>n</Text></Stack> }\n`
    for (const [chain, message] of [[chains.hook, shape[3]], [chains.alias, /`double` is read here, and nothing declares it natively/]] as const) {
      for (const target of TARGETS) {
        expectBuilds({ ...chain, 'src/App.tsx': importer(`<Web>${reads}</Web>`) }, target)
        expectRefused({ ...chain, 'src/App.tsx': importer(reads) }, target, message)
      }
    }
  })
})

// ── a function only the router calls: it holds its guards and hooks by name, not as an expression ──────────────────────

const REFUSED_HOOK = 'function track(): boolean { return (useQuery<Item[]>(() => items.query()).data()?.length ?? 0) > 0 }'

const routed = (declarations: string, options = ', afterEach: [track]') => `${HTTP}import { createRouter, RouterProvider, RouterView } from '@pyreon/router'
${declarations}
function Home() { return <Text>home</Text> }
export function App() {
  const router = createRouter({ routes: [{ path: '/', component: Home }]${options} })
  return <RouterProvider router={router}><RouterView /></RouterProvider>
}
`

describe('a function the router calls by name', () => {
  it('that lowers builds, declared for the router to call', () => {
    for (const target of TARGETS) {
      const built = expectBuilds({ 'src/App.tsx': routed('function track(): void { nums.set([1]) }') }, target)
      expect(built.code, target).toMatch(/\b(?:func|fun) track\b/)
    }
  })

  it('that cannot lower is refused, never left out as if nothing called it', () => {
    for (const target of TARGETS) expectRefused({ 'src/App.tsx': routed(REFUSED_HOOK) }, target, /`useQuery\(…\)` is called in `track`, a plain function/)
  })

  it('that cannot lower and comes from another file is refused in the file of the router', () => {
    const files = { 'src/App.tsx': routed("import { track } from './track'"), 'src/track.tsx': `${HTTP}export ${REFUSED_HOOK}\n` }
    for (const target of TARGETS) expectRefused(files, target, /`track` is imported from '\.\/track'/)
  })

  it('that no router names is left out, and the app builds', () => {
    for (const target of TARGETS) {
      const built = expectBuilds({ 'src/App.tsx': routed(REFUSED_HOOK, '') }, target)
      expect(built.warnings.join('\n'), target).toContain('`track` is left out of the')
    }
  })
})

// A component's own name hides the file's, so reading it does not reach a helper of that name that cannot lower.
describe('a name of the component that the file has too', () => {
  const file = (body: string, more = ''): Record<string, string> => ({ 'src/App.tsx': `${HTTP}import { computed } from '@pyreon/reactivity'\n${REFUSED_HOOK}\n${more}\n${body}\n` })
  const OWN: Record<string, string> = {
    'a signal': "export function App() { const track = signal('a'); return <Stack><Text>{track()}</Text></Stack> }",
    'a computed': "export function App() { const word = signal('a'); const track = computed(() => word() + '!'); return <Stack><Text>{track()}</Text></Stack> }",
    'a prop': 'export function App({ track }: { track: string }) { return <Stack><Text>{track}</Text></Stack> }',
  }

  it.each(Object.entries(OWN))('%s: the app builds, and the helper is left out', (_, body) => {
    for (const target of TARGETS) expect(expectBuilds(file(body), target).warnings.join('\n'), target).toContain('`track` is left out of the')
  })

  it.each(Object.entries(OWN))('%s: another component that calls the helper is refused', (_, body) => {
    const reader = 'function Reader() { return <Text>{String(track())}</Text> }'
    for (const target of TARGETS) expectRefused(file(body, reader), target, /`useQuery\(…\)` is called in `track`, a plain function/)
  })
})
