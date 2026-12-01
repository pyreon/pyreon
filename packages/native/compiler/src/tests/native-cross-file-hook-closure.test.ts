// #4953: `bearer(() => useAuth().store.token())` with `useAuth` a store from ANOTHER file emitted `useAuth.store.token()`
// — a name that exists nowhere natively — and `native check` was clean. A store imported from a compiled `.tsx` file
// now LOWERS there (module-index.ts, `ModuleItemEmitter.shared`; the lowering itself is locked by
// native-cross-file-declarations.test.ts). Only a whole `const x = useX(…)` statement in a component inlines a hook from
// another file; any other call of one (a closure handed to a runtime helper, a handler, module scope) is named, on both
// targets, once per hook, exactly when NO compiled file's output declares it — read from the module index, so an
// `export { f }`, a default export, a barrel and a `tsconfig` path alias resolve as the build resolves them.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { transform, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'

const root = mkdtempSync(join(tmpdir(), 'pyreon-cross-file-hook-closure-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

let seq = 0

/** Write `files` and compile each `.tsx` one as `pyreon-native build` does: one input set, every file in it. */
function project(files: Record<string, string>): { dir: string; out: (target: 'swift' | 'kotlin', name: string) => { code: string; warnings: string[] } } {
  const dir = join(root, `p${seq++}`)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  const compiledModules = Object.keys(files).filter((n) => n.endsWith('.tsx')).map((n) => join(dir, n))

  return { dir, out: (target, name) => transform(files[name]!, { target, filename: join(dir, name), compiledModules }) }
}

function warningsOf(files: Record<string, string>, entry: string): Record<'swift' | 'kotlin', string[]> {
  const p = project(files)

  return { swift: p.out('swift', entry).warnings, kotlin: p.out('kotlin', entry).warnings }
}

/** Every `.tsx` file of the project compiled together, as ONE module per target. */
function expectModuleCompiles(files: Record<string, string>): void {
  const p = project(files)
  const names = Object.keys(files).filter((n) => n.endsWith('.tsx'))
  const s = validateSwiftFilesWithStubs(names.map((n) => p.out('swift', n).code))
  expect(s.ok ? [] : [s.error]).toEqual([])
  const k = validateKotlinFiles(names.map((n) => p.out('kotlin', n).code))
  expect(k.ok ? [] : [k.error]).toEqual([])
}

const named = (ws: readonly string[], hook: string): string[] => ws.filter((w) => w.startsWith(`${hook}() is imported from `))

const SHARED = `import { signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'
import { Text } from '@pyreon/primitives'

export const useAuth = defineStore('auth', () => {
  const token = signal('')
  return { token }
})

export function Hello() {
  return <Text>{useAuth().store.token()}</Text>
}
`

const APP = `import { createHttp } from '@pyreon/http'
import { bearer } from '@pyreon/http/middleware'
import { useQuery } from '@pyreon/query'
import { Stack, Text } from '@pyreon/primitives'
import { useAuth } from './Shared'

type Me = { name: string }

const api = createHttp({ baseUrl: 'https://api.example.com', use: [bearer(() => useAuth().store.token())] })
const getMe = api.endpoint('GET /v1/me')

export function App() {
  const me = useQuery<Me>(() => getMe.query())
  return (
    <Stack>
      <Text>{me.data()?.name ?? ''}</Text>
    </Stack>
  )
}
`

const COUNTER = `import { signal } from '@pyreon/reactivity'
export function useCounter(start: number) {
  const n = signal(start)
  return n
}
`

describe('a hook or store from another file, called where it cannot be inlined (#4953)', () => {
  it('a cross-file store in a bearer token closure lowers, and is not named on either target', () => {
    const p = project({ 'Shared.tsx': SHARED, 'App.tsx': APP })
    for (const target of ['swift', 'kotlin'] as const) expect(named(p.out(target, 'App.tsx').warnings, 'useAuth'), target).toEqual([])
    expect(p.out('swift', 'App.tsx').code).toContain('PyreonStore_auth.shared.token')
  })

  it('the same store in a `.ts` module (not compiled) is named', () => {
    const w = warningsOf({ 'shared.ts': SHARED.replace(/export function Hello[\s\S]*/, ''), 'App.tsx': APP.replace("'./Shared'", "'./shared'") }, 'App.tsx')
    for (const target of ['swift', 'kotlin'] as const) expect(named(w[target], 'useAuth'), target).toHaveLength(1)
  })

  it('the file that defines the store is not affected', () => {
    const w = warningsOf({ 'Shared.tsx': SHARED, 'App.tsx': APP }, 'Shared.tsx')
    expect(named(w.swift, 'useAuth')).toEqual([])
  })

  it('a cross-file hook in a handler closure is named', () => {
    const w = warningsOf(
      {
        'counter.ts': COUNTER,
        'App.tsx': `import { Button } from '@pyreon/primitives'
import { useCounter } from './counter'
export function App() {
  return <Button onPress={() => useCounter(1).set(2)}>go</Button>
}
`,
      },
      'App.tsx',
    )
    expect(named(w.swift, 'useCounter')).toHaveLength(1)
    expect(named(w.kotlin, 'useCounter')).toHaveLength(1)
  })

  it('a statement the inliner handles is not named', () => {
    const w = warningsOf(
      {
        'counter.ts': COUNTER,
        'App.tsx': `import { Stack, Text } from '@pyreon/primitives'
import { useCounter } from './counter'
export function App() {
  const n = useCounter(1)
  return <Stack><Text>{String(n())}</Text></Stack>
}
`,
      },
      'App.tsx',
    )
    expect(named(w.swift, 'useCounter')).toEqual([])
  })

  it('a same-file store in the token closure still lowers, unnamed', () => {
    const app = APP.replace("import { useAuth } from './Shared'\n", '').replace(
      'type Me = { name: string }',
      "import { signal } from '@pyreon/reactivity'\nimport { defineStore } from '@pyreon/store'\nconst useAuth = defineStore('auth', () => {\n  const token = signal('')\n  return { token }\n})\ntype Me = { name: string }",
    )
    const out = transform(app, { target: 'swift' })
    expect(named(out.warnings, 'useAuth')).toEqual([])
    expect(out.code).toContain('PyreonStore_auth.shared.token')
  })
})

// Review of #4971: the rule is "not declared by any compiled file's output", not "a `use*` import survived".
describe('a call is named only when no compiled file declares it (#4953 review)', () => {
  const UTIL = `export function useLabel(n: number): string {
  return 'n' + String(n)
}
`
  const USES = `import { Stack, Text, Button } from '@pyreon/primitives'
import { useLabel } from './Util'
export function App() {
  return (
    <Stack>
      <Text>{useLabel(1)}</Text>
      <Button onPress={() => console.log(useLabel(2))}>go</Button>
    </Stack>
  )
}
`

  it('a plain function a compiled sibling exports is not named, and the pair compiles as one module', () => {
    const w = warningsOf({ 'Util.tsx': UTIL, 'App.tsx': USES }, 'App.tsx')
    expect(named(w.swift, 'useLabel')).toEqual([])
    expect(named(w.kotlin, 'useLabel')).toEqual([])
    expectModuleCompiles({ 'Util.tsx': UTIL, 'App.tsx': USES })
  })

  // Review of the consolidation: #4971's own resolver read only `export function` / `export const`, so each of these
  // was warned "the build fails" although it builds. The rule is now read from the module index and the home's parse.
  const forms: Record<string, Record<string, string>> = {
    'a local function exported by `export { useLabel }`': {
      'Util.tsx': `function useLabel(n: number): string {\n  return 'n' + String(n)\n}\nexport { useLabel }\n`,
      'App.tsx': USES,
    },
    'a default-exported function': {
      'Util.tsx': `export default function useLabel(n: number): string {\n  return 'n' + String(n)\n}\n`,
      'App.tsx': USES.replace("import { useLabel } from './Util'", "import useLabel from './Util'"),
    },
    'a `.ts` barrel with `export * from`': {
      'Util.tsx': UTIL,
      'index.ts': `export * from './Util'\n`,
      'App.tsx': USES.replace("'./Util'", "'./index'"),
    },
    'a tsconfig path alias (`@/Util`)': {
      'tsconfig.json': `{\n  // comments and trailing commas, as tsconfig allows\n  "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["./src/*"], }, },\n}\n`,
      'src/Util.tsx': UTIL,
      'src/App.tsx': USES.replace("'./Util'", "'@/Util'"),
    },
  }
  for (const [label, files] of Object.entries(forms)) {
    it(`${label}: not named, and the project compiles as one module`, () => {
      const app = Object.keys(files).find((n) => n.endsWith('App.tsx'))!
      const w = warningsOf(files, app)
      expect(named(w.swift, 'useLabel')).toEqual([])
      expect(named(w.kotlin, 'useLabel')).toEqual([])
      expectModuleCompiles(files)
    })
  }

  it('the same function in a `.ts` module (not compiled) is named', () => {
    const w = warningsOf({ 'util.ts': UTIL, 'App.tsx': USES.replace("'./Util'", "'./util'") }, 'App.tsx')
    expect(named(w.swift, 'useLabel')).toHaveLength(1)
  })

  it('the issue shape through a path alias that resolves (`@/stores/auth`) lowers like the relative import', () => {
    const p = project({
      'tsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
      'src/stores/auth.tsx': SHARED,
      'src/App.tsx': APP.replace("'./Shared'", "'@/stores/auth'"),
    })
    for (const target of ['swift', 'kotlin'] as const) expect(named(p.out(target, 'src/App.tsx').warnings, 'useAuth'), target).toEqual([])
    expect(p.out('swift', 'src/App.tsx').code).toContain('PyreonStore_auth.shared.token')
  })

  it('an alias no config resolves is named without claiming the build fails', () => {
    const w = warningsOf({ 'Shared.tsx': SHARED, 'App.tsx': APP.replace("'./Shared'", "'@/stores/auth'") }, 'App.tsx')
    for (const target of ['swift', 'kotlin'] as const) {
      const hits = named(w[target], 'useAuth')
      expect(hits, target).toHaveLength(1)
      expect(hits[0]).toContain('could not resolve')
      expect(hits[0]).not.toContain('so the build fails')
    }
  })

  it('a namespace import (`auth.useAuth()`) is named by the namespace', () => {
    const app = APP.replace("import { useAuth } from './Shared'", "import * as auth from './Shared'").replace('useAuth().store', 'auth.useAuth().store')
    const w = warningsOf({ 'Shared.tsx': SHARED, 'App.tsx': app }, 'App.tsx')
    for (const target of ['swift', 'kotlin'] as const) {
      expect(w[target].filter((x) => x.startsWith('`auth` is a namespace import') && x.includes('`auth.useAuth`')), target).toHaveLength(1)
    }
  })
})
