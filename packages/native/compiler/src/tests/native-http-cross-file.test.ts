// An `@pyreon/http` client or endpoint declared in one app file and used in another lowers exactly as it does when both
// sit in one file (#5162).
//
// `createHttp(…)` and `client.endpoint(…)` are metadata the http plugin's module scan records per FILE, so a file that
// IMPORTED `listItems` from `./data` had no record of it: `useQuery(() => listItems.query())` fell to "useQuery options
// function must return an object literal" and the emit read `items.data()` with no `PyreonQuery` and no `.task`, on
// both targets. The importing file now reads what the declaring module's own scan recorded (`ModuleScan.importedBindings`,
// through the build's module index), so every reader of a request (`useQuery`, `useFetch`, a mutation) sees an imported
// endpoint, and an endpoint declared here on an imported client.
//
// Each project is written to disk and compiled the way `pyreon-native build` compiles it: one transform per file, with
// its real path and ONE module index per target.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createModuleIndex } from '../module-index'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'

const root = mkdtempSync(join(tmpdir(), 'pyreon-http-cross-file-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

let seq = 0
type Target = 'swift' | 'kotlin'
type Built = Record<string, Record<Target, { code: string; warnings: string[] }>>

/** Write `files`, compile every `.tsx` for both targets with one module index per target (as the CLI does). */
function build(files: Record<string, string>): Built {
  const dir = join(root, `p${seq++}`)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  const tsx = Object.keys(files).filter((n) => n.endsWith('.tsx'))
  const out: Built = {}
  for (const target of ['swift', 'kotlin'] as const) {
    const moduleIndex = createModuleIndex({ compiledModules: tsx.map((n) => join(dir, n)) })
    for (const name of tsx) {
      const r = transform(files[name]!, { target, filename: join(dir, name), moduleIndex })
      out[name] ??= { swift: { code: '', warnings: [] }, kotlin: { code: '', warnings: [] } }
      out[name]![target] = { code: r.code, warnings: r.warnings }
    }
  }

  return out
}

/** `code` without its `Items` declaration: a type exported from another compiled file is declared there, once. */
function lowered(code: string): string {
  return code.replace(/struct Items: Codable \{\n  var names: \[String\]\n\}\n{0,2}/, '').replace(/@Serializable\ndata class Items\(var names: List<String>\)\n{0,2}/, '')
}

/** How many files of a build declare `Items` for `target`: exactly one, wherever the type is written. */
function itemsDeclarations(built: Built, target: Target): number {
  return Object.values(built).filter((f) => lowered(f[target].code) !== f[target].code).length
}

const APP_BODY = `export function App() {
  const items = useQuery<Items>(() => listItems.query())
  return (
    <Stack>
      <For each={() => items.data()?.names ?? []} by={(n) => n}>
        {(n) => <Text>{n}</Text>}
      </For>
    </Stack>
  )
}
`

/** The issue's `one/`: everything in one file. */
const ONE = {
  'App.tsx': `import { For } from '@pyreon/core'
import { createHttp } from '@pyreon/http'
import { useQuery } from '@pyreon/query'
import { Stack, Text } from '@pyreon/primitives'

type Items = { names: string[] }
const http = createHttp({ baseUrl: 'http://localhost:8080' })
const listItems = http.endpoint<'GET /items', (raw: unknown) => Items>('GET /items')

${APP_BODY}`,
}

const DATA = `import { createHttp } from '@pyreon/http'
export type Items = { names: string[] }
const http = createHttp({ baseUrl: 'http://localhost:8080' })
export const listItems = http.endpoint<'GET /items', (raw: unknown) => Items>('GET /items')
`

const APP_IMPORTING = (spec: string, names = 'listItems, type Items', body = APP_BODY) => `import { For } from '@pyreon/core'
import { useQuery } from '@pyreon/query'
import { Stack, Text } from '@pyreon/primitives'
import { ${names} } from '${spec}'

${body}`

/** The issue's `two/`: the endpoint in `data.tsx`. */
const TWO = { 'data.tsx': DATA, 'App.tsx': APP_IMPORTING('./data') }

describe('an endpoint imported from another file lowers like a same-file one (#5162)', () => {
  const one = build(ONE)
  const two = build(TWO)

  for (const target of ['swift', 'kotlin'] as const) {
    it(`${target}: no warning, and the App emits exactly the single-file App`, () => {
      expect(two['App.tsx']![target].warnings).toEqual([])
      expect(two['data.tsx']![target].warnings).toEqual([])
      expect(lowered(two['App.tsx']![target].code)).toBe(lowered(one['App.tsx']![target].code))
      expect(itemsDeclarations(two, target)).toBe(1)
      expect(two['App.tsx']![target].code).toContain('PyreonQuery<Items>(')
    })
  }

  it('the declaring file still emits nothing for the client and the endpoint', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      expect(two['data.tsx']![target].code).not.toContain('listItems')
      expect(two['data.tsx']![target].code).not.toContain('createHttp')
    }
  })

  it.runIf(isSwiftcAvailable())('Swift: the two files typecheck together', () => {
    const v = validateSwiftFilesWithStubs([two['data.tsx']!.swift.code, two['App.tsx']!.swift.code])
    expect(v.ok, v.error).toBe(true)
  })

  it.runIf(isKotlincAvailable())('Kotlin: the two files typecheck together', () => {
    const v = validateKotlinFiles([two['data.tsx']!.kotlin.code, two['App.tsx']!.kotlin.code])
    expect(v.ok, v.error).toBe(true)
  })
})

describe('the rest of the class lowers too', () => {
  const one = build(ONE)

  it('a `.ts` module, a barrel re-export and an aliased import', () => {
    const cases = [
      { 'data.ts': DATA, 'App.tsx': APP_IMPORTING('./data') },
      { 'api/data.tsx': DATA, 'api/index.ts': `export { listItems } from './data'\nexport type { Items } from './data'\n`, 'App.tsx': APP_IMPORTING('./api') },
      // Metadata declares nothing natively, so an imported endpoint may be renamed freely.
      { 'data.tsx': DATA, 'App.tsx': APP_IMPORTING('./data', 'listItems as fetchItems, type Items', APP_BODY.replace('listItems.query()', 'fetchItems.query()')) },
    ]
    for (const files of cases) {
      const built = build(files)
      for (const target of ['swift', 'kotlin'] as const) {
        expect(built['App.tsx']![target].warnings, JSON.stringify(Object.keys(files))).toEqual([])
        expect(lowered(built['App.tsx']![target].code)).toBe(lowered(one['App.tsx']![target].code))
        expect(itemsDeclarations(built, target)).toBe(1)
      }
    }
  })

  it('an endpoint declared here on a client imported from another file', () => {
    const built = build({
      'client.tsx': `import { createHttp } from '@pyreon/http'\nexport const http = createHttp({ baseUrl: 'http://localhost:8080' })\n`,
      'App.tsx': `import { For } from '@pyreon/core'
import { useQuery } from '@pyreon/query'
import { Stack, Text } from '@pyreon/primitives'
import { http } from './client'

type Items = { names: string[] }
const listItems = http.endpoint<'GET /items', (raw: unknown) => Items>('GET /items')

${APP_BODY}`,
    })
    for (const target of ['swift', 'kotlin'] as const) {
      expect(built['App.tsx']![target].warnings).toEqual([])
      expect(built['App.tsx']![target].code).toBe(one['App.tsx']![target].code)
    }
  })

  it('three files: the client, the endpoints declared on it, and the screen', () => {
    const built = build({
      'client.tsx': `import { createHttp } from '@pyreon/http'\nexport const http = createHttp({ baseUrl: 'http://localhost:8080' })\n`,
      'api.tsx': `import { http } from './client'\nexport type Items = { names: string[] }\nexport const listItems = http.endpoint<'GET /items', (raw: unknown) => Items>('GET /items')\n`,
      'App.tsx': APP_IMPORTING('./api'),
    })
    for (const target of ['swift', 'kotlin'] as const) {
      for (const file of ['client.tsx', 'api.tsx', 'App.tsx']) expect(built[file]![target].warnings, file).toEqual([])
      expect(lowered(built['App.tsx']![target].code)).toBe(lowered(one['App.tsx']![target].code))
      expect(itemsDeclarations(built, target)).toBe(1)
    }
  })

  it('an import cycle between the declaring file and the screen still lowers (each module is scanned once)', () => {
    const built = build({
      'data.tsx': `import { createHttp } from '@pyreon/http'\nimport { BASE } from './App'\nexport type Items = { names: string[] }\nconst http = createHttp({ baseUrl: 'http://localhost:8080' })\nexport const listItems = http.endpoint<'GET /items', (raw: unknown) => Items>('GET /items')\nexport const label = (): string => BASE\n`,
      'App.tsx': `export const BASE = 'items'\n${APP_IMPORTING('./data')}`,
    })
    for (const target of ['swift', 'kotlin'] as const) {
      expect(built['App.tsx']![target].warnings).toEqual([])
      expect(built['App.tsx']![target].code).toContain('PyreonQuery<Items>(')
    }
  })

  it('useFetch of an imported endpoint', () => {
    const fetchApp = (decl: string, imp: string) => `import { useFetch } from '@pyreon/hooks'
import { Stack, Text } from '@pyreon/primitives'
${imp}
${decl}
export function App() {
  const r = useFetch<Items>(listItems())
  return <Stack><Text>{String(r.data()?.names.length ?? 0)}</Text></Stack>
}
`
    const local = build({ 'App.tsx': fetchApp(`import { createHttp } from '@pyreon/http'\ntype Items = { names: string[] }\nconst http = createHttp({ baseUrl: 'http://localhost:8080' })\nconst listItems = http.endpoint<'GET /items', (raw: unknown) => Items>('GET /items')`, '') })
    const imported = build({ 'data.tsx': DATA, 'App.tsx': fetchApp('', `import { listItems, type Items } from './data'`) })
    for (const target of ['swift', 'kotlin'] as const) {
      expect(imported['App.tsx']![target].warnings).toEqual([])
      expect(lowered(imported['App.tsx']![target].code)).toBe(lowered(local['App.tsx']![target].code))
      expect(itemsDeclarations(imported, target)).toBe(1)
    }
  })

  it('a client whose bearer token is read in its own file stays web, by name, instead of losing the token', () => {
    const built = build({
      'data.tsx': `import { createHttp } from '@pyreon/http'
import { bearer } from '@pyreon/http/middleware'
export type Items = { names: string[] }
const token = (): string => 'secret'
const http = createHttp({ baseUrl: 'http://localhost:8080', use: [bearer(() => token())] })
export const listItems = http.endpoint<'GET /items', (raw: unknown) => Items>('GET /items')
`,
      'App.tsx': APP_IMPORTING('./data'),
    })
    for (const target of ['swift', 'kotlin'] as const) {
      const w = built['App.tsx']![target].warnings.join('\n')
      expect(w).toContain('bearer')
      expect(w).toContain('data.tsx')
      expect(built['App.tsx']![target].code).not.toContain('PyreonQuery<Items>')
    }
  })
})
