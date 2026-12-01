// #4953: `bearer(() => useAuth().store.token())` with `useAuth` a store from ANOTHER file emitted `useAuth.store.token()`
// — a name that exists nowhere natively — and `native check` was clean. Only a whole `const x = useX(…)` statement in
// a component inlines a hook from another file (and a store lowers only in the file that defines it); every other
// call of one (a closure handed to a runtime helper, a handler, module scope) is now named, on both targets, once per
// hook. A statement the inliner handles, and a same-file store, are not.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const root = mkdtempSync(join(tmpdir(), 'pyreon-cross-file-hook-closure-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

let seq = 0

function warningsOf(files: Record<string, string>, entry: string): Record<'swift' | 'kotlin', string[]> {
  const dir = join(root, `p${seq++}`)
  mkdirSync(dir, { recursive: true })
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
  const run = (target: 'swift' | 'kotlin'): string[] => transform(files[entry]!, { target, filename: join(dir, entry) }).warnings

  return { swift: run('swift'), kotlin: run('kotlin') }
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
  it('a cross-file store in a bearer token closure is named on both targets', () => {
    const w = warningsOf({ 'Shared.tsx': SHARED, 'App.tsx': APP }, 'App.tsx')
    for (const target of ['swift', 'kotlin'] as const) {
      const hits = named(w[target], 'useAuth')
      expect(hits, target).toHaveLength(1)
      expect(hits[0]).toContain("imported from './Shared'")
      expect(hits[0]).toContain('bearer(() => …)')
    }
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
