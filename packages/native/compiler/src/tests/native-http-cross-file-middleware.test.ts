// A `createHttp` client with `use: [...]` middleware, declared in one app file and called from another (#5162).
//
// The real-app shape: the token store in `session.tsx`, the client and endpoints in `mine.ts`, the screen in
// `screens/List.tsx`. The importing file declined every request of the client ("its `bearer` token is read in mine.ts …
// This call stays web"), a warning, yet the view still read the dropped `list` query ("cannot find 'list' in scope") and
// the mutation's handler became empty — a broken build with exit 0 from `check`. A bearer token is an expression of the
// client's file, built into each request where it is sent: it now lowers in the importing file when every name it reads is
// the same declaration there (the store, carried in by the compiler), exactly as in one file.
//
// The class: wherever a request cannot lower, the declaration and every read go the same way. A declined declaration that
// the component still reads, and a `mutate` / endpoint call that cannot build its request, fail the compile with the
// reason (`transform` throws; `pyreon-native check` exits non-zero) instead of a warning plus an emit that does not build or
// silently does nothing. Every lowered build here is compiled with swiftc and kotlinc.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createModuleIndex } from '../module-index'
import { transform, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'

const root = mkdtempSync(join(tmpdir(), 'pyreon-http-cross-file-mw-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

let seq = 0
type Target = 'swift' | 'kotlin'
type Out = { code: string; warnings: string[] } | { error: string }

/** Write `files`, compile every `.tsx` for `target` with one module index (as `pyreon-native build` does). */
function build(files: Record<string, string>, target: Target): Record<string, Out> {
  const dir = join(root, `p${seq++}`)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  const tsx = Object.keys(files).filter((n) => n.endsWith('.tsx'))
  const moduleIndex = createModuleIndex({ compiledModules: tsx.map((n) => join(dir, n)) })
  const out: Record<string, Out> = {}
  for (const name of tsx) {
    try {
      out[name] = transform(files[name]!, { target, filename: join(dir, name), moduleIndex })
    } catch (error) {
      out[name] = { error: (error as Error).message }
    }
  }

  return out
}

const code = (o: Out | undefined): string => (o !== undefined && 'code' in o ? o.code : `<error: ${o === undefined ? 'missing' : o.error}>`)
const warnings = (o: Out | undefined): string[] => (o !== undefined && 'warnings' in o ? o.warnings : [])
/** How each target reads the session store's token (a store is an app-wide singleton on both). */
const TOKEN: Record<Target, string> = { swift: 'token: { PyreonStore_session.shared.token }', kotlin: 'token = { PyreonStore_session.token }' }

/** Every file lowered with no middleware warning, and the whole module compiles for `target`. */
function expectLoweredAndCompiles(built: Record<string, Out>, target: Target): void {
  for (const [name, o] of Object.entries(built)) {
    expect('error' in o ? o.error : '', `${name} ${target}`).toBe('')
    expect(warnings(o).filter((w) => /middleware|bearer|stays web/.test(w)), `${name} ${target}`).toEqual([])
  }
  const codes = Object.values(built).map(code)
  const v = target === 'swift' ? validateSwiftFilesWithStubs(codes) : validateKotlinFiles(codes)
  expect(v.ok ? '' : String(v.error), `${target} compile`).toBe('')
}

/** The compile of `file` fails with a `[Pyreon]` error naming `read` and containing `reason`. */
function expectRefused(built: Record<string, Out>, file: string, read: RegExp, reason: RegExp): void {
  const o = built[file]
  const error = o !== undefined && 'error' in o ? o.error : ''
  expect(error, `${file} must be refused; emitted:\n${code(o)}`).toMatch(/^\[Pyreon\] /)
  expect(error).toMatch(read)
  expect(error).toMatch(reason)
}

// --- the real-app shape (names changed, shapes and import style exact) -------------------------------------------

const SESSION = `import { signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'
export const useSession = defineStore('session', () => {
  const token = signal('')
  return { token }
})
`

const MINE = (use: string, imports = "import { bearer } from '@pyreon/http/middleware'\nimport { useSession } from './session'") => `import { createHttp } from '@pyreon/http'
${imports}
export type Item = { id: string; title: string }
export type Items = { items: Item[] }
export type Reply = { id: string; status: string }
const mine = createHttp({ baseUrl: 'http://localhost:8091', use: [${use}] })
export const itemsRead = mine.endpoint<'GET /v1/items', (raw: unknown) => Items>('GET /v1/items')
export const answer = mine.endpoint<'POST /v1/replies/:id/:action', (raw: unknown) => Reply>('POST /v1/replies/:id/:action')
`

const LIST = (from = '../mine') => `import { computed } from '@pyreon/reactivity'
import { For, Show } from '@pyreon/core'
import { useMutation, useQuery } from '@pyreon/query'
import { Button, Scroll, Stack, Text } from '@pyreon/primitives'
import { answer, itemsRead } from '${from}'
import type { Item, Items, Reply } from '${from}'
export function List() {
  const list = useQuery<Items>(() => itemsRead.query())
  const items = computed<Item[]>(() => list.data()?.items ?? [])
  const answering = useMutation<Reply, Error, { params: { id: string; action: string }; json: Record<string, string> }>({
    ...answer.mutation({ invalidates: [itemsRead] }),
  })
  const failed = computed(() => answering.error() !== undefined)
  return (
    <Stack>
      <Show when={failed()}><Text>failed</Text></Show>
      <Scroll>
        <For each={() => items()} by={(m) => m.id}>
          {(m) => (
            <Stack>
              <Text>{m.title}</Text>
              <Button onPress={() => answering.mutate({ params: { id: m.id, action: 'accept' }, json: {} })} disabled={answering.isPending()}>ok</Button>
            </Stack>
          )}
        </For>
      </Scroll>
    </Stack>
  )
}
`

const APP = `import { Button } from '@pyreon/primitives'
import { useSession } from './session'
export function App() {
  return <Button onPress={() => useSession().store.token.set('t')}>sign in</Button>
}
`

/** The second screen: another bearer client (base URL with a path) and the `tables.data()?.upcoming` reads. */
const BOOKINGS = `import { createHttp } from '@pyreon/http'
import { bearer } from '@pyreon/http/middleware'
import { useSession } from './session'
export type Booking = { id: string; at: string; venue: { name: string } }
export type MyBookings = { upcoming: Booking[] }
const host = createHttp({ baseUrl: 'http://localhost:8091/h', use: [bearer(() => useSession().store.token())] })
export const myBookings = host.endpoint<'GET /v1/bookings/mine', (raw: unknown) => MyBookings>('GET /v1/bookings/mine')
`

const TABLES = `import { computed } from '@pyreon/reactivity'
import { For, Show } from '@pyreon/core'
import { useQuery } from '@pyreon/query'
import { Stack, Text } from '@pyreon/primitives'
import { myBookings } from '../bookings'
import type { MyBookings } from '../bookings'
export function Tables() {
  const tables = useQuery<MyBookings>(() => myBookings.query())
  const any = computed(() => (tables.data()?.upcoming.length ?? 0) > 0)
  return (
    <Stack>
      <Show when={any()}><Text>upcoming</Text></Show>
      <For each={() => tables.data()?.upcoming ?? []} by={(b) => b.id}>
        {(b) => <Stack><Text>{b.at}</Text><Text>{b.venue.name}</Text></Stack>}
      </For>
    </Stack>
  )
}
`

const REAL = {
  'src/session.tsx': SESSION,
  'src/mine.ts': MINE('bearer(() => useSession().store.token())'),
  'src/screens/List.tsx': LIST(),
  'src/App.tsx': APP,
  'src/bookings.ts': BOOKINGS,
  'src/screens/Tables.tsx': TABLES,
}

describe('a bearer client declared in another file lowers where its endpoints are called (#5162)', () => {
  for (const target of ['swift', 'kotlin'] as const) {
    it(`the real-app layout: query, mutation with invalidates, and the second screen lower and compile (${target})`, () => {
      const built = build(REAL, target)
      expectLoweredAndCompiles(built, target)
      const list = code(built['src/screens/List.tsx'])
      // The query is declared, the mutation sends its request, and both carry the store's token.
      expect(list).toMatch(target === 'swift' ? /var list = PyreonQuery<Items>/ : /val list = remember \{ PyreonQuery<Items>/)
      expect(list).toContain('http://localhost:8091/v1/replies/')
      expect(list.split(TOKEN[target]).length - 1).toBeGreaterThanOrEqual(2)
      expect(list).toContain('GET:http://localhost:8091/v1/items')
      const tables = code(built['src/screens/Tables.tsx'])
      expect(tables).toContain('http://localhost:8091/h/v1/bookings/mine')
      expect(tables).toContain(TOKEN[target])
      // `name` is declared non-optional, so the text is the field itself (`pyreonOptionalText` is only for an optional).
      if (target === 'swift') {
        expect(tables).toMatch(/Text\(verbatim: "\\\(b\.venue\.name\)"\)|Text\(b\.venue\.name\)/)
        expect(tables).not.toContain('pyreonOptionalText(b.venue.name')
      }
    })
  }

  it('lowers exactly as the same client declared in the screen file does (as on 0.58)', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const imported = code(build(REAL, target)['src/screens/List.tsx'])
      const local = code(
        build(
          {
            'src/session.tsx': SESSION,
            'src/screens/List.tsx': `${MINE('bearer(() => useSession().store.token())', "import { bearer } from '@pyreon/http/middleware'\nimport { useSession } from '../session'").replace(/^export (type|const) /gm, '$1 ')}${LIST().replace(/^import (type )?\{[^}]*\} from '\.\.\/mine'\n/gm, '')}`,
          },
          target,
        )['src/screens/List.tsx'],
      )
      // The single-file build declares the types itself; the request code is the same.
      const requests = (c: string): string[] => c.match(/PyreonHttpRequest\([^\n]*|middleware: \[[^\n]*/g) ?? []
      expect(requests(imported), target).toEqual(requests(local))
      expect(requests(imported).length, target).toBeGreaterThan(0)
    }
  })

  for (const target of ['swift', 'kotlin'] as const) {
    it(`several entries, and a client re-exported through a barrel, lower and compile (${target})`, () => {
      const built = build(
        {
          'src/session.tsx': SESSION,
          'src/mine.ts': MINE("retry({ limit: 3, statuses: [503] }), bearer(() => useSession().store.token()), logger()", "import { bearer, logger, retry } from '@pyreon/http/middleware'\nimport { useSession } from './session'"),
          'src/api/index.ts': "export { answer, itemsRead } from '../mine'\nexport type { Item, Items, Reply } from '../mine'\n",
          'src/screens/List.tsx': LIST('../api'),
        },
        target,
      )
      expectLoweredAndCompiles(built, target)
      const list = code(built['src/screens/List.tsx'])
      expect(list).toContain(TOKEN[target])
      expect(list).toMatch(/PyreonRetryPolicy\(limit( =|:) 3/)
    })
  }

  it('a store this file imports itself, from the same module, is the same store', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const built = build(
        {
          'src/session.tsx': SESSION,
          'src/mine.ts': MINE('bearer(() => useSession().store.token())'),
          'src/screens/List.tsx': LIST().replace("import { answer, itemsRead } from '../mine'", "import { answer, itemsRead } from '../mine'\nimport { useSession } from '../session'").replace('<Text>failed</Text>', '<Text>{useSession().store.token()}</Text>'),
        },
        target,
      )
      expectLoweredAndCompiles(built, target)
    }
  })

  // The common real shape: the screen that calls the endpoint also signs in, through the same store.
  it('a screen that imports the store itself to write it lowers and compiles', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const built = build(
        {
          'src/session.tsx': SESSION,
          'src/mine.ts': MINE('bearer(() => useSession().store.token())'),
          'src/screens/List.tsx': LIST()
            .replace("import { answer, itemsRead } from '../mine'", "import { answer, itemsRead } from '../mine'\nimport { useSession } from '../session'")
            .replace('<Show when={failed()}>', "<Button onPress={() => useSession().store.token.set('t')}>in</Button>\n      <Show when={failed()}>"),
        },
        target,
      )
      expectLoweredAndCompiles(built, target)
      expect(code(built['src/screens/List.tsx']), target).toContain(TOKEN[target])
    }
  })

  it('a client file that imports the store under an alias lowers: the store has one native name', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const built = build(
        {
          'src/session.tsx': SESSION,
          'src/mine.ts': MINE('bearer(() => useS().store.token())', "import { bearer } from '@pyreon/http/middleware'\nimport { useSession as useS } from './session'"),
          'src/screens/List.tsx': LIST(),
        },
        target,
      )
      expectLoweredAndCompiles(built, target)
      expect(code(built['src/screens/List.tsx']), target).toContain(TOKEN[target])
    }
  })

  // Natively a declaration has ONE name, so a screen that imports the store under an alias cannot read it at all: that
  // read (and the token, which needs the store under its declared name) is refused, never a dangling `useS`.
  it('a screen that imports the store under an alias is refused, naming the alias', () => {
    for (const clientImport of ["import { useSession } from './session'", "import { useSession as useS } from './session'"]) {
      for (const target of ['swift', 'kotlin'] as const) {
        const built = build(
          {
            'src/session.tsx': SESSION,
            'src/mine.ts': MINE(`bearer(() => ${clientImport.includes(' as ') ? 'useS' : 'useSession'}().store.token())`, `import { bearer } from '@pyreon/http/middleware'\n${clientImport}`),
            'src/screens/List.tsx': LIST()
              .replace("import { answer, itemsRead } from '../mine'", "import { answer, itemsRead } from '../mine'\nimport { useSession as useT } from '../session'")
              .replace('<Show when={failed()}>', "<Button onPress={() => useT().store.token.set('t')}>in</Button>\n      <Show when={failed()}>"),
          },
          target,
        )
        expectRefused(built, 'src/screens/List.tsx', /is read|cannot build its request/, /imports as `useT`|under another name than the item `useSession`/)
      }
    }
  })
})

describe('the carry changes nothing for a file that only imports a component', () => {
  // `carryDeclaringModuleItems` runs for every value import; a component's module that imports a store must not change
  // what the importing screen emits (the carried store is `external`: typing only, never declared or read here).
  const ROW = (withStore: boolean) => `import { Button } from '@pyreon/primitives'
${withStore ? "import { useSession } from './session'\n" : ''}export function Row(props: { label: string }) {
  return <Button onPress={() => ${withStore ? "useSession().store.token.set('t')" : 'void 0'}}>{props.label}</Button>
}
`
  const SCREEN = `import { Stack } from '@pyreon/primitives'
import { Row } from './row'
export function Screen() {
  return <Stack><Row label="a" /></Stack>
}
`
  for (const target of ['swift', 'kotlin'] as const) {
    it(`the screen emits the same with or without a store in the component's module (${target})`, () => {
      const withStore = build({ 'src/session.tsx': SESSION, 'src/row.tsx': ROW(true), 'src/screen.tsx': SCREEN }, target)
      const without = build({ 'src/session.tsx': SESSION, 'src/row.tsx': ROW(false), 'src/screen.tsx': SCREEN }, target)
      expect(code(withStore['src/screen.tsx'])).toBe(code(without['src/screen.tsx']))
      expect(code(withStore['src/screen.tsx'])).not.toContain('PyreonStore_session')
      expectLoweredAndCompiles(withStore, target)
    })
  }
})

describe('middleware that cannot lower: the declaration and every read go the same way', () => {
  const refused = (files: Record<string, string>, reason: RegExp): void => {
    for (const target of ['swift', 'kotlin'] as const) {
      const built = build(files, target)
      // Refused at the first construct that cannot lower and is used: the mutation's call, or the query's read.
      expectRefused(built, 'src/screens/List.tsx', /`answering\.mutate\(…\)` cannot build its request|`list` is read in List/, reason)
    }
  }

  it('a custom middleware function on a cross-file client', () => {
    refused(
      {
        'src/mine.ts': MINE('stamp', "import type { HttpMiddleware } from '@pyreon/http'\nconst stamp: HttpMiddleware = (req, next) => next(req)"),
        'src/screens/List.tsx': LIST(),
      },
      /custom middleware function/,
    )
  })

  it('a bearer token read from a function of the client file itself', () => {
    refused(
      {
        'src/mine.ts': MINE('bearer(() => token())', "import { bearer } from '@pyreon/http/middleware'\nconst token = (): string => 'secret'"),
        'src/screens/List.tsx': LIST(),
      },
      /token reads `token`, which mine\.ts .* does not import from an app module/,
    )
  })

  it('a bearer token read from a store this file shadows with its own binding', () => {
    refused(
      {
        'src/session.tsx': SESSION,
        'src/mine.ts': MINE('bearer(() => useSession().store.token())'),
        'src/screens/List.tsx': LIST().replace('export function List() {', "const useSession = (): string => 'other'\nexport function List() {\n  void useSession"),
      },
      /token reads `useSession`/,
    )
  })

  it('a same-file client with `refresh(…)`: the query read and the mutation call are refused', () => {
    const one = (body: string): Record<string, string> => ({
      'src/screens/List.tsx': `${MINE("refresh({ refresh: async () => 'x' })", "import { refresh } from '@pyreon/http/middleware'").replace(/^export (type|const) /gm, '$1 ')}${body}`,
    })
    for (const target of ['swift', 'kotlin'] as const) {
      // A query alone: its read would name nothing natively.
      const queryOnly = `import { For } from '@pyreon/core'
import { useQuery } from '@pyreon/query'
import { Stack, Text } from '@pyreon/primitives'
export function List() {
  const list = useQuery<Items>(() => itemsRead.query())
  return (
    <Stack>
      <For each={() => list.data()?.items ?? []} by={(m) => m.id}>
        {(m) => <Text>{m.title}</Text>}
      </For>
    </Stack>
  )
}
`
      expectRefused(build(one(queryOnly), target), 'src/screens/List.tsx', /`list` is read in List/, /refresh\(…\)/)
      // A mutation alone: its handler would send nothing natively.
      const mutationOnly = `import { useMutation } from '@pyreon/query'
import { Button } from '@pyreon/primitives'
export function Send() {
  const answering = useMutation<Reply>(answer.mutation())
  return <Button onPress={() => answering.mutate({ params: { id: '1', action: 'accept' } })}>ok</Button>
}
`
      expectRefused(build(one(mutationOnly), target), 'src/screens/List.tsx', /`answering\.mutate\(…\)` cannot build its request/, /refresh\(…\)/)
    }
  })

  it('a declined declaration nothing reads stays a warning', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const built = build(
        {
          'src/screens/List.tsx': `${MINE("refresh({ refresh: async () => 'x' })", "import { refresh } from '@pyreon/http/middleware'").replace(/^export (type|const) /gm, '$1 ')}import { useQuery } from '@pyreon/query'
import { Text } from '@pyreon/primitives'
export function List() {
  const list = useQuery<Items>(() => itemsRead.query())
  void list
  return <Text>x</Text>
}
`,
        },
        target,
      )
      const o = built['src/screens/List.tsx']
      expect(o !== undefined && 'error' in o ? o.error : '').toBe('')
      expect(warnings(o).join('\n')).toMatch(/refresh\(…\)/)
    }
  })
})
