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
import { transform, transformOrRefusal, validateKotlinFiles, validateSwiftFilesWithStubs } from './first-party-plugins'

const root = mkdtempSync(join(tmpdir(), 'pyreon-http-cross-file-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

let seq = 0
type Target = 'swift' | 'kotlin'
type Built = Record<string, Record<Target, { code: string; warnings: string[]; refused?: string | undefined }>>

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
      const r = transformOrRefusal(files[name]!, { target, filename: join(dir, name), moduleIndex })
      out[name] ??= { swift: { code: '', warnings: [] }, kotlin: { code: '', warnings: [] } }
      out[name]![target] = { code: r.code, warnings: r.warnings, refused: r.refused }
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

  it('a client whose bearer token reads a function of its own file is refused, by name, instead of losing the token', () => {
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
      // `items` is read by the view: refused with the reason, not emitted reading nothing (#5162).
      const refused = built['App.tsx']![target].refused ?? ''
      expect(refused).toMatch(/^\[Pyreon\] `items` is read in App/)
      expect(refused).toMatch(/token reads `token`, which data\.tsx .* does not import from an app module/)
    }
  })
})

/** The code of the request to `url` in `code`: from its URL to the next request (its middleware follows the URL). */
function requestTo(code: string, url: string): string {
  const at = code.indexOf(`"${url}"`)
  if (at === -1) return ''
  const next = code.indexOf('PyreonHttpRequest(', at)

  return code.slice(at, next === -1 ? undefined : next)
}

// Review of #5162's fix: four shapes that lowered, compiled and warned nothing, yet sent the wrong request.
describe('an imported endpoint never sends a different request than its declaration says', () => {
  it.each(['swift', 'kotlin'] as const)('%s: three same-named client files keep their own host and middleware', (target) => {
    const api = (host: string, path: string, name: string, type: string, use: string) => `import { createHttp } from '@pyreon/http'
import { retry, logger } from '@pyreon/http/middleware'
export type ${type} = { names: string[] }
const http = createHttp({ baseUrl: 'https://${host}.example.com'${use} })
export const ${name} = http.endpoint<'GET ${path}', (raw: unknown) => ${type}>('GET ${path}')
`
    const built = build({
      'users/api.tsx': api('users', '/users', 'listUsers', 'Users', ', use: [retry({ limit: 1 })]'),
      'posts/api.tsx': api('posts', '/posts', 'listPosts', 'Posts', ', use: [logger()]'),
      'tags/api.tsx': api('tags', '/tags', 'listTags', 'Tags', ''),
      'App.tsx': `import { useQuery } from '@pyreon/query'
import { Stack, Text } from '@pyreon/primitives'
import { listUsers, type Users } from './users/api'
import { listPosts, type Posts } from './posts/api'
import { listTags, type Tags } from './tags/api'
export function App() {
  const u = useQuery<Users>(() => listUsers.query())
  const p = useQuery<Posts>(() => listPosts.query())
  const t = useQuery<Tags>(() => listTags.query())
  return <Stack><Text>{String(u.data()?.names.length ?? 0)}</Text><Text>{String(p.data()?.names.length ?? 0)}</Text><Text>{String(t.data()?.names.length ?? 0)}</Text></Stack>
}
`,
    })
    const app = built['App.tsx']![target]
    expect(app.warnings).toEqual([])
    const users = requestTo(app.code, 'https://users.example.com/users')
    const posts = requestTo(app.code, 'https://posts.example.com/posts')
    const tags = requestTo(app.code, 'https://tags.example.com/tags')
    for (const r of [users, posts, tags]) expect(r).not.toBe('')
    expect(app.code).not.toMatch(/https:\/\/\w+\.example\.com\/(?!(users|posts|tags)\b)/)
    expect(app.code).not.toContain('tags.example.com/posts')
    expect(app.code).not.toContain('tags.example.com/users')
    const retry = target === 'swift' ? '.retry(' : 'Retry('
    const logger = target === 'swift' ? '.logger(' : 'Logger('
    expect([users.includes(retry), users.includes(logger)]).toEqual([true, false])
    expect([posts.includes(retry), posts.includes(logger)]).toEqual([false, true])
    expect([tags.includes(retry), tags.includes(logger)]).toEqual([false, false])
    const codes = ['users/api.tsx', 'posts/api.tsx', 'tags/api.tsx', 'App.tsx'].map((n) => built[n]![target].code)
    if (target === 'swift' && isSwiftcAvailable()) {
      const v = validateSwiftFilesWithStubs(codes)
      expect(v.ok, v.error).toBe(true)
    }
    if (target === 'kotlin' && isKotlincAvailable()) {
      const v = validateKotlinFiles(codes)
      expect(v.ok, v.error).toBe(true)
    }
  })

  describe('a mutation invalidating imported endpoints invalidates what the single-file one does', () => {
    const decls = (exp: string, use: string) => `${exp}type Item = { id: string; likes: number }
${exp}type Items = { items: Item[] }
const api = createHttp({ baseUrl: 'https://api.example.com/v2'${use} })
${exp}const list = api.endpoint<'GET /items', (raw: unknown) => Items>('GET /items')
${exp}const one = api.endpoint<'GET /items/:id', (raw: unknown) => Item>('GET /items/:id')
${exp}const like = api.endpoint<'POST /items/:id/like', (raw: unknown) => Item>('POST /items/:id/like')
`
    const head = (use: string) => `import { createHttp } from '@pyreon/http'
${use === '' ? '' : `import { retry, logger } from '@pyreon/http/middleware'\n`}`
    const app = (imports: string) => `import { useMutation } from '@pyreon/query'
import { Button, Text } from '@pyreon/primitives'
${imports}
export function C() {
  const m = useMutation<Item, Error, { params: { id: string } }>(like.mutation({ invalidates: [list, one] }))
  return <Button onPress={() => m.mutate({ params: { id: '3' } })}><Text>{m.data()?.id ?? ''}</Text></Button>
}
`
    for (const [label, use] of [['without middleware', ''], ['with client middleware', ', use: [retry({ limit: 2 }), logger()]']] as const) {
      const single = build({ 'App.tsx': app(head(use) + decls('', use)) })
      const cross = build({ 'data.tsx': head(use) + decls('export ', use), 'App.tsx': app(`import { list, one, like, type Item } from './data'`) })
      for (const target of ['swift', 'kotlin'] as const) {
        it(`${target}, ${label}: the single-file App's warnings (no false "not a GET endpoint"), and its mutate call`, () => {
          const mutate = (code: string): string => code.split('\n').filter((l) => l.includes('GET:https://api.example.com/v2/items')).join('\n')
          const crossApp = cross['App.tsx']![target]
          expect(crossApp.warnings.filter((w) => w.includes('GET'))).toEqual([])
          expect(crossApp.warnings).toEqual(single['App.tsx']![target].warnings)
          expect(mutate(crossApp.code)).not.toBe('')
          expect(mutate(crossApp.code)).toBe(mutate(single['App.tsx']![target].code))
          const codes = [cross['data.tsx']![target].code, crossApp.code]
          if (target === 'swift' && isSwiftcAvailable()) {
            const v = validateSwiftFilesWithStubs(codes)
            expect(v.ok, v.error).toBe(true)
          }
          if (target === 'kotlin' && isKotlincAvailable()) {
            const v = validateKotlinFiles(codes)
            expect(v.ok, v.error).toBe(true)
          }
        })
      }
    }
  })

  // The Lathe layout #5162 was filed for: types, schema and endpoints in one file, the screen in another. The schema's
  // `s.number()` is the only evidence that `price` may be fractional; the struct is declared where the type is.
  describe('a `response` schema types the decode struct wherever the schema, type, endpoint and call live', () => {
    const SCHEMA = `import { s } from '@pyreon/validate'
export const book_schema = s.object({ id: s.string(), price: s.number(), pages: s.number().int() })
`
    const TYPE = `export type Book = { id: string; price: number; pages: number }
`
    const CLIENT = `import { createHttp } from '@pyreon/http'
import { standardSchema } from '@pyreon/http/schema'
const api = createHttp({ baseUrl: 'http://localhost:5199/v1', schema: standardSchema })
`
    const ENDPOINT = `export const getBook = api.endpoint('GET /books/:bookId', { response: book_schema })
`
    const SCREEN = `import { useQuery } from '@pyreon/query'
import { Stack, Text } from '@pyreon/primitives'
`
    const BODY = `export function App() {
  const b = useQuery<Book>(() => getBook.query({ params: { bookId: '1' } }))
  return <Stack><Text>{String(b.data()?.price ?? 0)}</Text></Stack>
}
`
    const own = `import { s } from '@pyreon/validate'\nexport const book_schema = s.object({ id: s.string(), price: s.number(), pages: s.number().int() })\n`
    const layouts: Record<string, Record<string, string>> = {
      'one file (the reference)': { 'App.tsx': SCREEN + CLIENT + own + TYPE + ENDPOINT + BODY },
      'lathe: types, schema and endpoints in data.tsx, the screen in App.tsx': {
        'data.tsx': CLIENT + own + TYPE + ENDPOINT,
        'App.tsx': SCREEN + `import { getBook, type Book } from './data'\n` + BODY,
      },
      'lathe, the screen compiled first': {
        'App.tsx': SCREEN + `import { getBook, type Book } from './data'\n` + BODY,
        'data.tsx': CLIENT + own + TYPE + ENDPOINT,
      },
      'the schema imported from a third file': {
        'schema.tsx': SCHEMA,
        'data.tsx': CLIENT + `import { book_schema } from './schema'\n` + TYPE + ENDPOINT,
        'App.tsx': SCREEN + `import { getBook, type Book } from './data'\n` + BODY,
      },
      'the type declared in a third file': {
        'types.tsx': TYPE,
        'data.tsx': CLIENT + own + ENDPOINT,
        'App.tsx': SCREEN + `import { getBook } from './data'\nimport type { Book } from './types'\n` + BODY,
      },
      'one file with the schema imported (a .ts module)': {
        'schema.ts': SCHEMA,
        'App.tsx': SCREEN + CLIENT + `import { book_schema } from './schema'\n` + TYPE + ENDPOINT + BODY,
      },
    }
    const bookDecl: Record<'swift' | 'kotlin', RegExp> = {
      swift: /struct Book: Codable \{\n  var id: String\n  var price: (\w+)\n  var pages: (\w+)\n\}/,
      kotlin: /data class Book\(var id: String, var price: (\w+), var pages: (\w+)\)/,
    }
    const expected = { swift: ['Double', 'Int'], kotlin: ['Double', 'Long'] }
    for (const [label, files] of Object.entries(layouts)) {
      const built = build(files)
      for (const target of ['swift', 'kotlin'] as const) {
        it(`${target}, ${label}: Book is declared once, price Double and pages integer, and the query lowers`, () => {
          const decls = Object.values(built).flatMap((f) => [...f[target].code.matchAll(new RegExp(bookDecl[target], 'g'))])
          expect(decls.map((m) => [m[1], m[2]])).toEqual([expected[target]])
          const app = built['App.tsx']![target]
          expect(app.code).toContain('PyreonQuery<Book>')
          expect(app.code).toContain('http://localhost:5199/v1/books/1')
          for (const f of Object.values(built)) expect(f[target].warnings).toEqual([])
          const codes = Object.values(built).map((f) => f[target].code)
          if (target === 'swift' && isSwiftcAvailable()) {
            const v = validateSwiftFilesWithStubs(codes)
            expect(v.ok, v.error).toBe(true)
          }
          if (target === 'kotlin' && isKotlincAvailable()) {
            const v = validateKotlinFiles(codes)
            expect(v.ok, v.error).toBe(true)
          }
        })
      }
    }

    // Without evidence the decoding file names the integer fields, also when the type is declared in another file (its
    // copy here is `external`, and was skipped, so neither file warned).
    const unproven = {
      'a schema that is no plugin item': CLIENT + `const book_schema = { parse: (raw: unknown) => raw }\n` + TYPE + ENDPOINT,
      'no schema at all': CLIENT + TYPE + `export const getBook = api.endpoint('GET /books/:bookId')\n`,
    }
    for (const [label, data] of Object.entries(unproven)) {
      it.each(['swift', 'kotlin'] as const)(`%s, ${label}: the decode of the imported type names its integer fields`, (target) => {
        const built = build({ 'data.tsx': data, 'App.tsx': SCREEN + `import { getBook, type Book } from './data'\n` + BODY })
        expect(built['App.tsx']![target].warnings.some((w) => w.includes('targets `Book`') && w.includes('`price`'))).toBe(true)
      })
    }
  })

  describe('a local binding of the endpoint name is read through scope', () => {
    const decls = (exp: string) => `import { createHttp } from '@pyreon/http'
${exp}type Items = { names: string[] }
const http = createHttp({ baseUrl: 'http://localhost:8080' })
${exp}const listItems = http.endpoint<'GET /items', (raw: unknown) => Items>('GET /items')
${exp}const other = http.endpoint<'GET /other', (raw: unknown) => Items>('GET /other')
`
    const body = `export function App() {
  const items = useQuery<Items>(() => listItems.query())
  return <Stack><Text>{String(items.data()?.names.length ?? 0)}</Text><Inner /></Stack>
}
function Inner() {
  const listItems = other
  const q = useQuery<Items>(() => listItems.query())
  return <Text>{String(q.data()?.names.length ?? 0)}</Text>
}
function Local() {
  const listItems = { query: () => ({ queryKey: ['local'], queryFn: async (): Promise<Items> => ({ names: ['a'] }) }) }
  // Not an endpoint, and its async queryFn does not lower: unread here, it stays a warning (read, it refuses the compile).
  const q = useQuery<Items>(() => listItems.query())
  void q
  return <Text>local</Text>
}
`
    const head = `import { useQuery } from '@pyreon/query'
import { Stack, Text } from '@pyreon/primitives'
`
    const layouts = {
      'one file': { 'App.tsx': head + decls('') + body },
      imported: { 'data.tsx': decls('export '), 'App.tsx': head + `import { listItems, other, type Items } from './data'\n` + body },
    }
    for (const [label, files] of Object.entries(layouts)) {
      for (const target of ['swift', 'kotlin'] as const) {
        it(`${target}, ${label}: \`const listItems = other\` requests /other, and a local object named listItems is not the endpoint`, () => {
          const app = build(files)['App.tsx']![target].code
          const urls = [...app.matchAll(/"http:\/\/localhost:8080(\/\w+)"/g)].map((m) => m[1])
          expect(urls).toEqual(['/items', '/other'])
        })
      }
    }
  })

  // `const listItems = other` is metadata like the endpoint itself: it declares nothing natively (it used to emit
  // `let listItems = other`, naming a declaration no native code makes), and its calls lower through it.
  describe('an alias of an endpoint declares nothing, and its calls lower', () => {
    const decls = (exp: string) => `import { createHttp } from '@pyreon/http'
${exp}type Items = { names: string[] }
const http = createHttp({ baseUrl: 'http://localhost:8080' })
${exp}const listItems = http.endpoint<'GET /items', (raw: unknown) => Items>('GET /items')
${exp}const other = http.endpoint<'GET /other', (raw: unknown) => Items>('GET /other')
${exp}const ping = http.endpoint('POST /ping')
`
    const body = `export function App() {
  const items = useQuery<Items>(() => listItems.query())
  return <Stack><Text>{String(items.data()?.names.length ?? 0)}</Text><Inner /></Stack>
}
function Inner() {
  const listItems = other
  const send = ping
  const q = useQuery<Items>(() => listItems.query())
  return <Button onPress={() => { send() }}><Text>{String(q.data()?.names.length ?? 0)}</Text></Button>
}
`
    const head = `import { useQuery } from '@pyreon/query'
import { Stack, Text, Button } from '@pyreon/primitives'
`
    const second = (exp: string) => `${exp}const rest = other\n${exp}const ship = ping\n`
    const bodyOfSecond = body.replace('  const listItems = other\n  const send = ping\n', '').replace('useQuery<Items>(() => listItems.query())\n  return <Button', 'useQuery<Items>(() => rest.query())\n  return <Button').replace('send()', 'ship()')
    const layouts = {
      'one file': { 'App.tsx': head + decls('') + body },
      imported: { 'data.tsx': decls('export '), 'App.tsx': head + `import { listItems, other, ping, type Items } from './data'\n` + body },
      'an alias of the file': { 'App.tsx': head + decls('') + second('') + bodyOfSecond },
      'an alias that another file exports': { 'data.tsx': decls('export ') + second('export '), 'App.tsx': head + `import { listItems, rest, ship, type Items } from './data'\n` + bodyOfSecond },
    }
    for (const [label, files] of Object.entries(layouts)) {
      const built = build(files)
      for (const target of ['swift', 'kotlin'] as const) {
        it(`${target}, ${label}: no alias declaration, /other queried, /ping sent, no warning, compiles`, () => {
          const app = built['App.tsx']![target]
          expect(app.warnings).toEqual([])
          expect(app.code).not.toMatch(/(let|val) (listItems|send|rest|ship) =/)
          expect(app.code).toContain('http://localhost:8080/other')
          expect(app.code).toContain('http://localhost:8080/ping')
          const codes = Object.values(built).map((f) => f[target].code)
          if (target === 'swift' && isSwiftcAvailable()) {
            const v = validateSwiftFilesWithStubs(codes)
            expect(v.ok, v.error).toBe(true)
          }
          if (target === 'kotlin' && isKotlincAvailable()) {
            const v = validateKotlinFiles(codes)
            expect(v.ok, v.error).toBe(true)
          }
        })
      }
    }
  })

  // An endpoint READ as a value (#5267's shapes) has nothing native to name: the build stops at the place, with what to write.
  describe('an endpoint read as a value stops the build', () => {
    const decls = `import { createHttp } from '@pyreon/http'
const http = createHttp({ baseUrl: 'http://localhost:8080' })
const other = http.endpoint('POST /other')
`
    const shapes: Record<string, [body: string, name: string, what?: string]> = {
      'passed to a function': [`  return <Button onPress={() => { const run = (f: () => void) => { f() }; run(other) }}><Text>b</Text></Button>`, 'other'],
      'in an array': [`  return <Button onPress={() => { [other].forEach((ep) => { ep() }) }}><Text>b</Text></Button>`, 'other'],
      'as a prop': [`  return <Button onPress={other}><Text>b</Text></Button>`, 'other'],
      'through an alias': [`  const send = other\n  return <Button onPress={() => { const g = (f: () => void) => f(); g(send) }}><Text>b</Text></Button>`, 'send'],
      'under a name that can change': [`  let send = other\n  return <Button onPress={() => { send() }}><Text>b</Text></Button>`, 'other'],
      'under a name in a handler': [`  return <Button onPress={() => { const send = other; send() }}><Text>b</Text></Button>`, 'other'],
      'as a method that is not called': [`  return <Button onPress={() => { const run = (f: unknown) => 1; run(other.query) }}><Text>b</Text></Button>`, 'other', '`other.query` is used here as a value'],
      'as a method it does not have': [`  return <Button onPress={() => { other.invalidate() }}><Text>b</Text></Button>`, 'other', 'the request `other` has no `invalidate` in native code'],
    }
    for (const [label, [body, name, what = `the request \`${name}\` is used as a value`]] of Object.entries(shapes)) {
      const src = `import { Text, Button } from '@pyreon/primitives'\n${decls}export function App() {\n${body}\n}\n`
      for (const target of ['swift', 'kotlin'] as const) {
        it(`${target}, ${label}`, () => {
          expect(() => transform(src, { target, filename: 'App.tsx' })).toThrow(`${what}, and a request declares nothing natively: only its calls lower. Write \`await ${name}(…)\``)
        })
      }
    }
  })

  // A NESTED scope (a callback's parameter, inside a handler) binding the endpoint's name: the call is that binding's.
  describe('a nested callback parameter named like the endpoint is not the endpoint', () => {
    const decls = (exp: string) => `import { createHttp } from '@pyreon/http'
const http = createHttp({ baseUrl: 'http://localhost:8080' })
${exp}const listItems = http.endpoint('POST /items')
`
    const body = `export function App() {
  return <Stack><Button onPress={() => { listItems() }}><Text>fires</Text></Button><Button onPress={() => { [() => {}].forEach((listItems) => { listItems() }) }}><Text>local</Text></Button></Stack>
}
`
    const head = `import { Stack, Text, Button } from '@pyreon/primitives'
`
    const layouts = {
      'one file': { 'App.tsx': head + decls('') + body },
      imported: { 'data.tsx': decls('export '), 'App.tsx': head + `import { listItems } from './data'\n` + body },
    }
    for (const [label, files] of Object.entries(layouts)) {
      const built = build(files)
      for (const target of ['swift', 'kotlin'] as const) {
        it(`${target}, ${label}: only the module binding's call sends a request`, () => {
          const app = built['App.tsx']![target]
          expect(app.code.match(/localhost:8080\/items/g)?.length).toBe(1)
          // Declined, not claimed and emptied: the endpoint recognizer leaves the closure's own call alone.
          expect(app.code).not.toMatch(/listItems (in|->) ""/)
          expect(app.warnings).toEqual([])
        })
      }
    }
  })
})
