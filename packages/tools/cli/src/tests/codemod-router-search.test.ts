/** `router-search`: a route's `validateSearch` is its `search`, and `useSearch()` reads it. */
import { describe, expect, it } from 'vitest'
import { CODEMODS, selectCodemods } from '../codemods'
import { loadTs } from '../typescript'
import { routerSearch } from '../codemods/router-search'

const run = (src: string, path = 'src/app.tsx') => routerSearch.transform(src, path)
const byHand = (src: string, path = 'src/app.tsx') => routerSearch.byHand!(src, path)
const lines = (...l: string[]) => `${l.join('\n')}\n`
const ROUTE = 'src/routes/orders.tsx'
/** A table is one of the router only in a file that imports it. */
const ROUTER = `import { createRouter } from '@pyreon/router'\n`
const ROUTED = `import { createRouter, defineSearch } from '@pyreon/router'\n`

describe('router-search', () => {
  it('is registered for 0.60', () => {
    expect(selectCodemods('0.59.0', '0.60.0')).toContain(routerSearch)
    expect(CODEMODS.filter((c) => c.id === 'router-search')).toHaveLength(1)
  })

  it('renames the field of a route, in every form it can be written', () => {
    expect(
      run(
        lines(
          `import { createRouter, lazyValidateSearch, useValidatedSearch } from '@pyreon/router'`,
          `const routes = [`,
          `  { path: '/a', component: A, validateSearch: (raw) => ({ page: Number(raw.page) || 1 }) },`,
          `  { path: '/b', component: B, validateSearch },`,
          `  { path: '/c', component: C, validateSearch(raw) { return raw } },`,
          `  { path: '/d', component: D, validateSearch: lazyValidateSearch(() => import('./d').then((m) => m.validateSearch)) },`,
          `]`,
          `const A = () => useValidatedSearch<{ page: number }>()().page`,
        ),
      ),
    ).toBe(
      lines(
        `import { createRouter, lazySearch, useSearch, defineSearch } from '@pyreon/router'`,
        `const routes = [`,
        `  { path: '/a', component: A, search: defineSearch((raw) => ({ page: Number(raw.page) || 1 })) },`,
        `  { path: '/b', component: B, search: defineSearch(validateSearch) },`,
        `  { path: '/c', component: C, search: defineSearch(function (raw) { return raw }) },`,
        `  { path: '/d', component: D, search: lazySearch(() => import('./d').then((m) => m.validateSearch)) },`,
        `]`,
        `const A = () => useSearch<{ page: number }>()().page`,
      ),
    )
  })

  it.each([
    [
      'an import of types only',
      `import type { RouteRecord, SearchValidator } from '@pyreon/router'`,
      `import type { RouteRecord, SearchReader } from '@pyreon/router'\nimport { defineSearch } from '@pyreon/router'`,
      'SearchReader',
    ],
    [
      'an import of everything',
      `import * as R from '@pyreon/router'\nimport { check } from './check'`,
      `import * as R from '@pyreon/router'\nimport { check } from './check'\nimport { defineSearch } from '@pyreon/router'`,
      'SearchValidator',
    ],
    ['the import is there under another name', `import { defineSearch as ds } from '@pyreon/router'`, `import { defineSearch as ds, defineSearch } from '@pyreon/router'`, 'SearchValidator'],
    ['an import of a subpath', `import '@pyreon/router/devtools'`, `import '@pyreon/router/devtools'\nimport { defineSearch } from '@pyreon/router'`, 'SearchValidator'],
    ['the import is there already', `import { defineSearch } from '@pyreon/router'`, `import { defineSearch } from '@pyreon/router'`, 'SearchValidator'],
    ['a trailing comma', `import {\n  createRouter,\n} from '@pyreon/router'`, `import {\n  createRouter, defineSearch,\n} from '@pyreon/router'`, 'SearchValidator'],
  ])('imports `defineSearch` once: %s', (_, before, after, type) => {
    const rest = (name: string, call: (x: string) => string, field: string) =>
      lines('', `const list: ${name} = read`, `export const routes = [{ path: '/a', ${field}: ${call('list')} }, { path: '/b', ${field}: ${call('check')} }]`)
    expect(run(before + rest('SearchValidator', (x) => x, 'validateSearch'))).toBe(after + rest(type, (x) => `defineSearch(${x})`, 'search'))
  })

  it('does not wrap a lazy search under another name', () => {
    expect(
      run(lines(`import { lazyValidateSearch as later } from '@pyreon/router'`, `export const routes = [{ path: '/a', validateSearch: later(load) }]`)),
    ).toBe(lines(`import { lazySearch as later } from '@pyreon/router'`, `export const routes = [{ path: '/a', search: later(load) }]`))
    expect(run(lines(`import { lazyValidateSearch } from '@pyreon/router'`, `export const validateSearch = lazyValidateSearch(load)`), ROUTE)).toBe(
      lines(`import { lazySearch } from '@pyreon/router'`, `export const search = lazySearch(load)`),
    )
  })

  it('leaves the objects of a file that does not import the router, and says what to do with a route', () => {
    for (const src of [
      `export const routes = [{ path: '/a', validateSearch: check, loader: ({ query }) => query }]\n`,
      `import { createRoute } from '@tanstack/react-router'\nexport const r = createRoute({ path: '/x', validateSearch: check })\n`,
      `import { x } from '@pyreon/router-tools'\nexport const r = { path: '/x', validateSearch: check }\n`,
      `import { signal } from '@pyreon/reactivity'\nexport const form = { path: '/upload', validateSearch(term) { return term.length > 2 } }\n`,
    ]) {
      expect(run(src)).toBeNull()
      expect(byHand(src).map((n) => n.message)).toEqual([expect.stringContaining('if this is a route: ')])
    }
  })

  it('renames a field under a quoted and a computed name', () => {
    expect(run(`${ROUTER}const r = [{ path: '/a', 'validateSearch': a }, { 'path': '/b', ['validateSearch']: b }]\n`)).toBe(
      `${ROUTED}const r = [{ path: '/a', search: defineSearch(a) }, { 'path': '/b', search: defineSearch(b) }]\n`,
    )
    // A name in brackets is a variable.
    expect(run(`${ROUTER}const r = { path: '/a', [validateSearch]: check }\n`)).toBeNull()
  })

  it('keeps the line ends of a file', () => {
    expect(run(`import { read } from './find'\r\nexport const validateSearch: Reader = read\r\n`, ROUTE)).toBe(
      `import { read } from './find'\r\nimport { defineSearch } from '@pyreon/router'\r\nconst validateSearch: Reader = read\r\nexport const search = defineSearch(validateSearch)\r\n`,
    )
  })

  it('leaves an object that is no route, and one that has both names', () => {
    expect(run(`${ROUTER}const form = { validateSearch: check }\n`)).toBeNull()
    expect(run(`${ROUTER}const route = { path: '/', search: a, validateSearch: b }\n`)).toBeNull()
  })

  const DEFINED = `import { defineSearch } from '@pyreon/router'\n`

  it.each([
    ['a constant', `export const validateSearch = z.object({ page })\n`, `${DEFINED}export const search = defineSearch(z.object({ page }))\n`],
    [
      'a constant next to a component with its own `search`',
      `export const validateSearch = read\nexport default () => { const search = useThing(); return search }\n`,
      `${DEFINED}export const search = defineSearch(read)\nexport default () => { const search = useThing(); return search }\n`,
    ],
    [
      'a function',
      `export function validateSearch(raw: Raw) { return raw }\n`,
      `${DEFINED}function validateSearch(raw: Raw) { return raw }\nexport const search = defineSearch(validateSearch)\n`,
    ],
    [
      'a constant with a type',
      `export const validateSearch: SearchValidator<Page> = read\n`,
      `${DEFINED}const validateSearch: SearchValidator<Page> = read\nexport const search = defineSearch(validateSearch)\n`,
    ],
    [
      'a comment at the end of the line',
      `export const validateSearch: Reader = read /* a */ // the rules\nconst n = 1\n`,
      `${DEFINED}const validateSearch: Reader = read /* a */ // the rules\nexport const search = defineSearch(validateSearch)\nconst n = 1\n`,
    ],
    [
      'semicolons',
      `export const validateSearch: Reader = read; /* the rules */\nconst n = 1;\n`,
      `${DEFINED}const validateSearch: Reader = read; /* the rules */\nexport const search = defineSearch(validateSearch);\nconst n = 1;\n`,
    ],
    [
      'code behind it on the line',
      `export function validateSearch(raw: Raw) { return raw } export const n = 1\n`,
      `${DEFINED}function validateSearch(raw: Raw) { return raw }\nexport const search = defineSearch(validateSearch)\n export const n = 1\n`,
    ],
    [
      'no semicolons, and a next line that would go on with it',
      `export function validateSearch(raw: Raw) { return raw }\n[1].map(use)\n`,
      `${DEFINED}function validateSearch(raw: Raw) { return raw }\nexport const search = defineSearch(validateSearch);\n[1].map(use)\n`,
    ],
    [
      'the semicolon of the next line',
      `export const validateSearch: Reader = read\n;(window as any).n = 1\n`,
      `${DEFINED}const validateSearch: Reader = read\n;\nexport const search = defineSearch(validateSearch);\n(window as any).n = 1\n`,
    ],
    [
      'a comment and a line break after `export`',
      `export/* kept */\nconst validateSearch: Reader = read`,
      `${DEFINED}/* kept */\nconst validateSearch: Reader = read\nexport const search = defineSearch(validateSearch)`,
    ],
    [
      'a doc comment, which stays with it',
      `// Copyright\n\n/** The filters. */\nexport const validateSearch = read\n`,
      `// Copyright\n\n${DEFINED}/** The filters. */\nexport const search = defineSearch(read)\n`,
    ],
    ['a comment for the compiler', `// @ts-nocheck\nexport const validateSearch = read\n`, `// @ts-nocheck\n${DEFINED}export const search = defineSearch(read)\n`],
    [
      'a doc comment of the file',
      `/** The orders. */\n\nexport const validateSearch = read\n`,
      `/** The orders. */\n\n${DEFINED}export const search = defineSearch(read)\n`,
    ],
    [
      'a type with the name `search`',
      `type search = string\nexport const validateSearch = read\n`,
      `${DEFINED}type search = string\nexport const search = defineSearch(read)\n`,
    ],
    [
      'a `search` of a function, a block, a parameter and an object',
      `export const validateSearch = read\nfunction f({ search }) { if (search) { let [search] = q; { var x = { search: 1 } } } }\n{ const search = 1 }\nfunction g() { var search = 1 }\nfunction h() { function search() {} }\nfor (const search of all) use(search)\nconst { search: found } = q\n`,
      `${DEFINED}export const search = defineSearch(read)\nfunction f({ search }) { if (search) { let [search] = q; { var x = { search: 1 } } } }\n{ const search = 1 }\nfunction g() { var search = 1 }\nfunction h() { function search() {} }\nfor (const search of all) use(search)\nconst { search: found } = q\n`,
    ],
  ])('the export of a route file is made by `defineSearch`: %s', (_, before, after) => {
    expect(run(before, ROUTE)).toBe(after)
    expect(run(after, ROUTE)).toBeNull()
  })

  it('keeps the name, and all its uses, of an export the file uses itself', () => {
    const next = run(
      lines(
        `import { useValidatedSearch } from '@pyreon/router'`,
        `export const validateSearch = (raw: Record<string, string>) => ({ page: Number(raw.page) || 1 })`,
        `type Search = ReturnType<typeof validateSearch>`,
        `export default function Orders() {`,
        `  const current = useValidatedSearch<Search>()`,
        `  return <p title={form.validateSearch}>{current().page}</p>`,
        `}`,
      ),
      ROUTE,
    )
    expect(next).toBe(
      lines(
        `import { useSearch, defineSearch } from '@pyreon/router'`,
        `const validateSearch = (raw: Record<string, string>) => ({ page: Number(raw.page) || 1 })`,
        `export const search = defineSearch(validateSearch)`,
        `type Search = ReturnType<typeof validateSearch>`,
        `export default function Orders() {`,
        `  const current = useSearch<Search>()`,
        `  return <p title={form.validateSearch}>{current().page}</p>`,
        `}`,
      ),
    )
  })

  it.each([
    ['an async function', `export const validateSearch = async (raw) => raw\n`, 'is synchronous'],
    ['an async function by its name', `async function read(raw) { return raw }\nexport const validateSearch = read\n`, 'is synchronous'],
    ['a declared async function', `export async function validateSearch(raw) { return raw }\n`, 'is synchronous'],
    ['a file that imports a `search`', `import { search } from './api'\nexport const validateSearch = read\n`, '`search` means something else'],
    ['a file that exports a `search`', `export const validateSearch = read\nexport const search = signal('')\n`, '`search` means something else'],
    ['a file that exports a module as `search`', `export const validateSearch = read\nexport * as search from './box'\n`, '`search` means something else'],
    ['a type `defineSearch`', `import { type defineSearch } from '@pyreon/router'\nexport const validateSearch = read\n`, '`defineSearch` means something else'],
    ['a type import of `defineSearch`', `import type { defineSearch } from '@pyreon/router'\nexport const validateSearch = read\n`, '`defineSearch` means something else'],
    ['none', `export const validateSearch = undefined\n`, 'remove this `validateSearch`'],
    ['none, by its name', `const none = null as never\nexport const validateSearch = none\n`, 'remove this `validateSearch`'],
    ['one that may be none', `export const validateSearch = on ? read : undefined\n`, 'there may be no check here'],
    ['a module', `export * as validateSearch from './rules'\n`, 'import the schema'],
    ['a file that exports one from elsewhere', `export const validateSearch = read\nexport { search } from './box'\n`, '`search` means something else'],
    ...[
      ['an object pattern', 'const { search } = store'],
      ['a renamed part of a pattern', 'const { text: { q: search } } = store'],
      ['an array pattern', 'const [, search = 1] = useThing()'],
      ['an enum', 'enum search { a }'],
      ['a namespace', 'namespace search { export const a = 1 }'],
      ['a class', 'class search {}'],
      ['a function', 'function search() {}'],
      ['an ambient constant', 'declare const search: string'],
      ['an import by `require`', `import search = require('./api')`],
      ['an import of everything', `import * as search from './api'`],
      ['a default import', `import search from './api'`],
      ['a `var` in a block', 'if (dev) { var search = 1 }'],
      ['a `var` of a loop', 'for (var search of all) use()'],
    ].map(([what, code]) => [`\`search\` is ${what}`, `export const validateSearch = read\n${code}\n`, '`search` means something else'] as [string, string, string]),
    [
      'overloads',
      `export function validateSearch(raw: Raw): Page\nexport function validateSearch(raw: Raw) { return raw }\n`,
      'has overloads',
    ],
    ['a part of an object', `export const { validateSearch } = rules\n`, 'import the schema'],
    ['a renamed part of an object', `export const { check: validateSearch } = rules\n`, 'import the schema'],
    ['a file with its own `defineSearch`', `import { defineSearch } from './find'\nexport const validateSearch = read\n`, '`defineSearch` means something else'],
    ['one of two names in a statement', `export const size = 20, validateSearch = read\n`, 'a statement of its own'],
    ['a re-export', `export { validateSearch } from './shared'\n`, 'import the schema'],
    ['an export under another local name', `export { read as validateSearch }\n`, 'import the schema'],
  ])('leaves the export of a route file, and says why: %s', (_, src, why) => {
    expect(run(src, ROUTE)).toBeNull()
    const said = byHand(src, ROUTE)
    expect(said).toHaveLength(1)
    expect(said[0]!.message).toContain(why)
    expect(src.split('\n')[said[0]!.line - 1]).toContain('validateSearch')
  })

  it.each([
    ['an async function', `const r = { path: '/', validateSearch: async (raw) => raw }\n`, 'is synchronous'],
    ['an async method', `const r = { path: '/', async validateSearch(raw) { return raw } }\n`, 'is synchronous'],
    ['an async function by its name', `const validateSearch = async (raw) => raw\nconst r = { path: '/', validateSearch }\n`, 'is synchronous'],
    ['an own `defineSearch`', `const defineSearch = 1\nconst r = { path: '/', validateSearch: read }\n`, '`defineSearch` means something else'],
    ['an own `defineSearch` as a parameter', `const f = (defineSearch) => ({ path: '/', validateSearch: read })\n`, '`defineSearch` means something else'],
    ['none', `const r = { path: '/', validateSearch: undefined }\n`, 'remove this `validateSearch`'],
    ['none in parentheses', `const r = { path: '/', validateSearch: (null as never) }\n`, 'remove this `validateSearch`'],
    ['none, by its name', `const none = void 0, no = none\nconst r = { path: '/', validateSearch: no }\n`, 'remove this `validateSearch`'],
    ...[
      ['a parameter', `const route = (path, validateSearch) => ({ path, validateSearch })`],
      ['a parameter over a constant', `const check = (raw) => raw\nfunction route(check) { return { path: '/', validateSearch: check } }`],
      ['a part of a parameter', `const route = ({ check }) => ({ path: '/', validateSearch: check })`],
      ['a field of a parameter', `const route = (o) => ({ path: '/', validateSearch: o.rules['check'] })`],
      ['a part of a parameter with a default', `const route = ({ check } = {}) => ({ path: '/', validateSearch: check })`],
      ['a part of a parameter, later', `const route = (o) => { const { check } = o; return { path: '/', validateSearch: check } }`],
      ['a parameter by another name', `const route = (o) => { const check = o as Check; return { path: '/', validateSearch: check! } }`],
      ['a branch of a condition', `const r = { path: '/', validateSearch: on ? read : undefined }`],
      ['the other branch', `const r = { path: '/', validateSearch: on ? undefined : read }`],
      ['an `&&`', `const r = { path: '/', validateSearch: on && read }`],
      ['the end of an `??`', `const r = { path: '/', validateSearch: a ?? undefined }`],
      ['an optional access', `const r = { path: '/', validateSearch: rules?.check }`],
      ['a variable of a loop', `for (const check of all) add({ path: '/', validateSearch: check })`],
      ['a field of `this`', `class A { route() { return { path: '/', validateSearch: this.check } } }`],
      ['a variable without a value', `let check\nconst r = { path: '/', validateSearch: check }`],
      ['a name for itself', `const a = b, b = a\nconst r = { path: '/', validateSearch: a }`],
    ].map(([what, code]) => [`${what}, which may be none`, `${code}\n`, 'write `...(check && { search: defineSearch(check) })`'] as [string, string, string]),
    ['a spread', `const r = { ...base, validateSearch }\n`, 'if this is a route'],
    ['the options of a helper', `const r = route('/o', { validateSearch: read })\n`, 'if this is a route'],
    ['both names', `const r = { path: '/', search: a, validateSearch: b }\n`, 'reads only `search`'],
    ['a getter', `const r = { path: '/', get validateSearch() { return read } }\n`, 'write this one as a field'],
    ['a generator', `const r = { path: '/', *validateSearch(raw) { yield raw } }\n`, 'write this one as a field'],
    ['a method that reads its object', `const r = { path: '/', size: 20, validateSearch(raw) { return { size: this.size } } }\n`, 'write this one as a field'],
    ['a method that reads its prototype', `const r = { path: '/', validateSearch(raw) { return super.read(raw) } }\n`, 'write this one as a field'],
  ])('leaves the field of an object, and says why: %s', (_, src, why) => {
    expect(run(ROUTER + src)).toBeNull()
    const said = byHand(ROUTER + src)
    expect(said).toHaveLength(1)
    expect(said[0]!.message).toContain(why)
  })

  it('leaves a component with the name of the old export', () => {
    expect(run(`export default function validateSearch() {}\n`, ROUTE)).toBeNull()
  })

  it('a check that is there for sure is wrapped, in whatever form it is named', () => {
    for (const [code, value] of [
      [`const f = (raw) => raw`, `f`],
      [`import { rules } from './rules'`, `rules.check`],
      [`import { rules } from './rules'\nconst { check } = rules`, `check`],
      [`let check = read`, `check`],
      [`const route = (check = read) => check`, `make('q')`],
      [`function check(raw) { return raw }`, `check`],
      [``, `on ? a : b`],
      [``, `mine ?? read`],
    ] as const) {
      expect(run(`${ROUTER}${code}\nconst r = { path: '/', validateSearch: ${value} }\n`)).toBe(`${ROUTED}${code}\nconst r = { path: '/', search: defineSearch(${value}) }\n`)
    }
    const inFactory = (parameter: string): string => `${ROUTER}const route = (${parameter}) => ({ path: '/', validateSearch: check })\n`
    for (const parameter of ['check = read', '{ check = read }']) expect(run(inFactory(parameter))).toContain('search: defineSearch(check)')
  })

  /** What the checks below use from their file. */
  const FILE = [
    `const filled = z.object({ page: z.coerce.number().int().min(1).default(1), q: z.string().optional(), sort: z.enum(['new', 'old'] as const).default('new') })`,
    `const strict = z.object({ q: z.string() }), code = z.string().transform((t) => JSON.parse(t))`,
    `const SIZE = 20, saved = {}, rules = { check: (raw) => ({ q: raw.q }) }`,
    `const text = (value) => value.trim()`,
    `function pageOf(raw) { if (!raw.page) throw new Error('page') }`,
    `function plain(raw) { return { q: raw.q } }`,
    `async function late(raw) { return { q: raw.q } }`,
    `let changed = (raw) => ({ q: raw.q })`,
  ]
  const table = (check: string): string => `${ROUTER}import { z } from 'zod'\nimport { imported, schema } from './rules'\n${FILE.join('\n')}\nconst r = { path: '/', validateSearch: ${check} }\n`

  /** The forms that need no note. */
  const SURE = [
    `(raw) => ({ page: Number(raw.page) || 1, q: raw.q ?? '' })`,
    `((raw: Record<string, string>) => ({ ...raw, 'a-b': raw['a-b'], 1: raw.q! as string }) as const) satisfies Reader`,
    `(raw) => { const page = Number(raw.page) || 1, least = -1; const q = raw.q; return { page: page < least ? least : page, q, none: undefined } }`,
    `function (raw) { return { tab: raw.tab === 'a' || raw.tab === 'b' ? raw.tab : null, open: Boolean(raw.open), list: Array.isArray(raw.q), kind: typeof raw.q } }`,
    `plain`,
    `() => ({ size: 20, text: \`a\`, on: true && 'x' })`,
    `filled`,
    `filled.parse`,
    `(raw) => filled.parse(raw)`,
    `(raw) => { return filled.safeParse(raw as Raw).data ?? { page: 1 } }`,
    `z.object({ q: z.string().trim().default('') })`,
    `z.object({}).parse`,
    `z.object({ a: z.string().min(3).optional(), b: z.optional(z.date()), c: z.enum(['a']).optional(), d: z.coerce.number().int().positive().max(50).default(20) })`,
    `z.object({ a: z.boolean().default(false), b: z.number().nonnegative().default(0), c: z.number().min(-2).default(-1) }).parse`,
  ]
  /** Everything else has one: what fails at some address, and what is harmless but not on the list. */
  const UNSURE = [
    // Refused, or no object.
    `schema`, `imported`, `schema.parse`, `rules.check`, `changed`, `pageOf`, `strict`, `strict.parse`, `(raw) => strict.parse(raw)`,
    `(raw) => schema.parse(raw)`,
    `(raw) => imported(raw)`,
    `(raw) => late(raw)`,
    `(raw) => raw.q`,
    `(raw) => raw.q && { q: raw.q }`,
    `(raw) => (raw.q ? { q: raw.q } : undefined)`,
    `(raw) => { if (raw.q) return { q: raw.q } }`,
    `(raw) => { raw.q }`,
    `(raw) => { return }`,
    `(raw) => {}`,
    // A call, or a read in what may be absent.
    `(raw) => ({ tags: raw.tags.split(',') })`,
    `(raw) => ({ n: raw.tags.length })`,
    `(raw) => ({ q: raw[SIZE] })`,
    `(raw) => ({ q: saved['q'] })`,
    `(raw) => ({ q: text(raw.q) })`,
    `(raw) => ({ q: JSON.parse(raw.q ?? '{}') })`,
    `(raw) => ({ q: Number.parse(raw.q) })`,
    `(raw) => ({ q: String(raw) })`,
    `(raw) => ({ q: String(...raw.q) })`,
    `(raw) => ({ q: \`\${raw}\` })`,
    `(raw) => ({ q: raw.a + raw })`,
    `(raw) => ({ q: 'a' in raw.q })`,
    `(raw) => ({ q: -raw })`,
    `(raw) => ({ q: raw.q === boom() })`,
    `(raw) => ({ q: raw.q ? boom() : 1 })`,
    `(raw) => ({ q: typeof boom() })`,
    `(raw) => ({ q: Number(boom()) })`,
    `(raw) => ({ [raw]: 1 })`,
    `(raw) => ({ ...saved.last.one })`,
    `(raw) => ({ get q() { return raw.q.trim() } })`,
    `(raw) => ({ q: missing })`,
    `(raw) => ({ missing })`,
    `(raw, own = boom()) => ({ q: raw.q })`,
    `(raw = boom()) => ({ q: raw.q })`,
    `(...raw) => ({ q: raw.q })`,
    `({ q: { length } }) => ({ size: 1 })`,
    `function* (raw) { return { q: raw.q } }`,
    // More than `const` lines, or a line that is no value.
    `(raw) => { let saved = {}; try { saved = JSON.parse(localStorage.getItem('filters')) } catch {}; return saved }`,
    `(raw) => { let q = raw.q; return { q } }`,
    `(raw) => { const q = raw.q.trim(); return { q } }`,
    `(raw) => { const { length } = raw.q; return { size: 1 } }`,
    `(raw) => { const n = q, q = raw.q; return { n } }`,
    `(raw) => { raw.q = undefined; return { q: raw.q } }`,
    `(raw) => { delete raw.q; return { q: raw.q } }`,
    `(raw) => { if (!raw.q) throw new Error('q'); return { q: raw.q } }`,
    `(raw) => { try { return { q: raw.q } } finally { throw new Error('q') } }`,
    `(raw) => { for (const key of raw) use(key); return { q: raw.q } }`,
    // A schema with code of the app, or used on something else.
    `filled.check`,
    `z.object({ f: z.any().optional() })`,
    `z.object({ f: code.optional() })`,
    `z.object({ f: code.default('') })`,
    `z.object({ f: z.string().transform(text).default('') })`,
    `z.object({ f: z.preprocess(text, z.string()).optional() })`,
    `z.object({ f: z.string().default(imported) })`,
    `z.object({ f: z.enum([imported]).optional() })`,
    `z.object({ f: z.string().min(imported).optional() })`,
    `z.object({ f: z.string().min(constructor).optional() })`,
    `z.object({ f: z.own.string().optional() })`,
    `z.object({ f: z.string().default('').min(1) })`,
    `z.object({ f: z.string().default(''), page: z.coerce.number() })`,
    `z.object({ schema })`,
    `z.object({ ...schema })`,
    `z.object(schema)`,
    `z.object({ q: z.string().default('') }, imported)`,
    `z.object({ q: z.string().default('') }).refine(imported)`,
    `z.strictObject({ q: z.string().default('') })`,
    `schema.object({ q: z.string().default('') })`,
    `z.object({ q: imported.string().default('') })`,
    `(raw) => filled.parse(raw.q)`,
    `(raw) => filled.parse(raw, imported)`,
    `(raw) => filled.parse()`,
    `(raw) => filled.check(raw)`,
    `(raw) => filled.safeParse(raw)`,
    `(raw) => filled.safeParse(raw).data`,
    `(raw) => filled.safeParse(raw).error ?? {}`,
    `(raw) => filled.safeParse(raw).data || {}`,
    `(raw) => filled.safeParse(raw).data ?? boom()`,
    `(raw) => filled.safeParse(raw).data ?? { q: boom() }`,
    `(raw) => schema.safeParse(raw).data ?? {}`,
    // A default that its own rules may refuse.
    `z.object({ f: z.coerce.number().min(1).default(0) })`,
    `z.object({ f: z.coerce.number().max(5).default(6) })`,
    `z.object({ f: z.coerce.number().min(1).int().default(1.5) })`,
    `z.object({ f: z.coerce.number().int().min(1).default(1.5) })`,
    `z.object({ f: z.number().positive().default(0) })`,
    `z.object({ f: z.number().nonnegative().default(-1) })`,
    `z.object({ f: z.number().default(1e999) })`,
    `z.object({ f: z.number().default('1') })`,
    `z.object({ f: z.string().min(1).default('') })`,
    `z.object({ f: z.string().min(2).default('5') })`,
    `z.object({ f: z.string().default(null) })`,
    `z.object({ f: z.string().default() })`,
    `z.object({ f: z.boolean().default(0) })`,
    `z.object({ f: z.enum(['a', 'b']).default('c') })`,
    `z.object({ f: z.enum('abc').default('a') })`,
    `z.object({ f: z.optional(z.picklist(['a', 'b']), 'c') })`,
    `z.object({ f: z.coerce.date().default('2020-01-01') })`,
    `z.object({ f: z.optional() })`,
    // Harmless, and not on the list.
    `(raw) => raw`,
    `({ page }) => ({ page })`,
    `(raw) => ({ q: raw.q?.trim() ?? '' })`,
    `(raw) => ({ size: SIZE })`,
    `(raw) => ({ size: +1 })`,
    `(raw) => ({ tags: [raw.tag] })`,
    `(raw) => ({ open: !raw.closed })`,
    `z.object({ q: z.string().catch('') })`,
  ]

  it.each([...SURE.map((check) => [check, false] as const), ...UNSURE.map((check) => [check, true] as const)])(
    'rewrites a check, and has a note unless its form shows that the page stays: %s',
    (check, says) => {
      const src = table(check)
      const line = src.split('\n').length - 1
      expect(run(src)).toBe(src.replace(ROUTER, ROUTED).replace(`validateSearch: ${check}`, `search: defineSearch(${check})`))
      expect(byHand(src)).toEqual(says ? [{ line, message: expect.stringMatching(/^an address this check refuses is not found now.*give the keys defaults, and pass the schema itself$/) }] : [])
      const file = src.replace(`const r = { path: '/', validateSearch: ${check} }`, `export const validateSearch = ${check}`)
      expect(byHand(file, ROUTE)).toHaveLength(says ? 1 : 0)
      // One it leaves has one note, the reason.
      expect(byHand(file.replace('const validateSearch', 'const size = 1, validateSearch'), ROUTE)).toHaveLength(1)
    },
  )

  it.each([
    [`import * as z from './own'`, `z.object({})`],
    [`const z = own`, `z.object({})`],
    [`const Number = own`, `(raw) => ({ q: Number(raw.q) })`],
    [`import { undefined } from './own'`, `(raw) => ({ q: undefined })`],
    [`import { String } from './own'`, `(raw) => ({ q: String(raw.q) })`],
    [`class Array { static isArray() { throw 1 } }`, `(raw) => ({ q: Array.isArray(raw.q) })`],
    [``, `(raw) => { const Boolean = raw.q; return { q: Boolean(1) } }`],
    [``, `(z) => z.object({})`],
  ])('a name of the file is not the one of the language or a library: %s %s', (own, check) => {
    expect(byHand(`${ROUTER}${own}\nconst r = { path: '/', validateSearch: ${check} }\n`)).toHaveLength(1)
  })

  it.each([
    [`import { z } from 'zod/v4'`, true],
    [`import z from 'zod'`, true],
    [`import * as z from 'valibot'`, false],
    [`import { s as z } from '@pyreon/validate'`, false],
  ])('knows the schemas of a library, and the `parse` of one: %s', (library, parses) => {
    const src = `${ROUTER}${library}\nconst r = { path: '/', validateSearch: z.object({ q: z.optional(z.picklist(['a', '']), '') }) }\n`
    expect(byHand(src)).toEqual([])
    expect(byHand(src.replace(/'(zod|valibot|@pyreon)/, `'$1-own`))).toHaveLength(1)
    for (const check of [`filled.parse`, `(raw) => filled.parse(raw)`, `(raw) => filled.safeParse(raw).data ?? {}`]) {
      expect(byHand(`${ROUTER}${library}\nconst filled = z.object({})\nconst r = { path: '/', validateSearch: ${check} }\n`)).toHaveLength(parses ? 0 : 1)
    }
  })

  it.each(SURE)('a form without a note takes an address without any key, and gives an object or refuses: %s', (check) => {
    const ts = loadTs('test')
    const rule: unknown = new Proxy(() => rule, { get: () => rule })
    const parse = (raw: { page?: string }) => {
      if (raw.page === 'x') throw new Error('page')

      return { page: 1 }
    }
    const object = () => ({ parse, safeParse: (raw: { page?: string }) => (raw.page === 'x' ? { success: false } : { success: true, data: parse(raw) }) })
    const z = new Proxy({}, { get: (_, name) => (name === 'object' ? object : rule) })
    const { outputText } = ts.transpileModule(`${FILE.join('\n')}\nreturn (${check})`, { compilerOptions: { target: ts.ScriptTarget.ESNext } })
    const made = new Function('z', outputText)(z) as ((raw: object) => unknown) | { parse: (raw: object) => unknown }
    const read = typeof made === 'function' ? made : made.parse
    const values = [undefined, '', 'x', '7', 'a,b', '{']
    expect(read(Object.create(null))).toBeTypeOf('object')
    for (const page of values) {
      for (const q of values) {
        const raw = Object.assign(Object.create(null), { page, q, tab: page, open: q })
        try {
          const given = read(raw)
          expect(typeof given === 'object' && given !== null).toBe(true)
        } catch (err) {
          expect((err as Error).message).toBe('page')
        }
      }
    }
  })

  it('reads a large table once', () => {
    const routes = Array.from({ length: 400 }, (_, i) => `function read${i}(raw) { const q = raw.q ?? ''; return { q, page: Number(raw.page) } }`)
    const src = `${ROUTER}${routes.join('\n')}\nexport const routes = [${routes.map((_, i) => `{ path: '/${i}', validateSearch: read${i} }`).join(', ')}]\n`
    const started = performance.now()
    expect(run(src)).toContain('search: defineSearch(read399)')
    expect(byHand(src)).toEqual([])
    expect(performance.now() - started).toBeLessThan(3000)
  })

  it('says that a layout and its page are read together', () => {
    const both = expect.stringContaining('`useSearch()` gives the keys of both')
    const table = lines(
      `import type { RouteRecord } from '@pyreon/router'; const OK = (raw) => ({ q: raw.q })`,
      `const routes: RouteRecord[] = [{`,
      `  path: '/', validateSearch: OK, children: [`,
      `    { path: 'a', validateSearch: OK },`,
      `    { path: 'b', children: [{ path: 'c', validateSearch: OK }] },`,
      `  ],`,
      `}, { path: '/d', validateSearch: OK }]`,
    )
    expect(byHand(table)).toEqual([
      { line: 4, message: both },
      { line: 5, message: both },
    ])
    expect(byHand(run(table)!)).toEqual([])
    // Of another library: what to do with a route is all there is to say.
    expect(byHand(table.replace('@pyreon/router', 'other-router')).map((n) => n.message)).toEqual(Array.from({ length: 4 }, () => expect.stringContaining('if this is a route')))
    for (const path of ['src/routes/_layout.tsx', 'src/routes/(shop)/_layout.jsx']) expect(byHand(`export const validateSearch = (raw) => ({ q: raw.q })\n`, path)).toEqual([{ line: 1, message: both }])
    expect(byHand(`export const validateSearch = (raw) => ({ q: raw.q })\n`, 'src/routes/my_layout.tsx')).toEqual([])
  })

  it('an export of a file that is no route stays: its importer still asks for it', () => {
    const src = `export const validateSearch = (raw) => schema.parse(raw)\n`
    expect(run(src, 'src/search-rules.ts')).toBeNull()
    expect(byHand(src, 'src/search-rules.ts')).toEqual([])
  })

  it('points at an export of a route file that is called `search` already', () => {
    const said = (src: string, path = ROUTE) => byHand(src, path).map((n) => `${n.line} ${n.message.split(':')[0]}`)
    const special = 'the export `search` of a route file is the check of its address now, and only `defineSearch(…)` makes one'
    expect(said(lines(`export const search = signal('')`))).toEqual([`1 ${special}`])
    expect(said(lines(`export function search() {}`))).toEqual([`1 ${special}`])
    expect(said(lines(`const search = signal('')`, `export { search }`))).toEqual([`2 ${special}`])
    expect(said(lines(`export * as search from './box'`))).toEqual([`1 ${special}`])
    for (const made of ['defineSearch(schema)', 'lazySearch(load)', 'R.defineSearch(schema)']) expect(said(lines(`export const search = ${made}`))).toEqual([])
    expect(said(lines(`import { defineSearch as ds } from '@pyreon/router'`, `export const search = ds(schema)`))).toEqual([])
    expect(said(lines(`export default function search() {}`))).toEqual([])
    expect(said(lines(`const search = signal('')`, `export const other = 1`))).toEqual([])
    expect(said(lines(`export const search = signal('')`), 'src/state.ts')).toEqual([])
  })

  it('points at the places that read the export of another file', () => {
    const src = lines(
      `import { validateSearch } from './routes/a'`,
      `import * as B from './routes/b'`,
      `const table = [{ path: '/b', component: B.default, search: B.validateSearch }]`,
      `const late = lazySearch(() => import('./routes/c').then(({ validateSearch }) => validateSearch))`,
      `const { validateSearch: other, page } = await import('./routes/d')`,
      `const last = B['validateSearch'] as RouteRecord['validateSearch']`,
      `const text = 'validateSearch', { a: validate } = B`,
    )
    const reads = 'a route file exports `search` in place of `validateSearch` now, and a route has the field `search`'
    expect(byHand(src).map((n) => `${n.line} ${n.message.split(':')[0]}`)).toEqual([1, 3, 4, 5, 6, 6].map((line) => `${line} ${reads}`))
    // An export of the route file itself is no such place.
    expect(byHand(`export const { validateSearch } = rules\n`, ROUTE)).toHaveLength(1)
    expect(byHand(`const { validateSearch } = rules\n`, ROUTE).map((n) => n.message)).toEqual([expect.stringContaining(reads)])
  })

  it('is done after one run', () => {
    for (const src of [`export const validateSearch = (raw) => ({ q: raw.q })\n`, lines(`export const validateSearch = (raw) => ({ q: raw.q })`, `export default () => { const search = f(validateSearch) }`)]) {
      const next = run(src, ROUTE)!
      expect(run(next, ROUTE)).toBeNull()
      expect(byHand(next, ROUTE)).toEqual([])
    }
    expect(run(`${ROUTER}const r = { path: '/', search: validateSearch }\n`)).toBeNull()
  })

  it('points at the hooks that are gone, under any local name', () => {
    const src = lines(
      `import { useSearchParams, useTypedSearchParams as typed } from '@pyreon/router'`,
      `const [a, setA] = useSearchParams({ page: '1' })`,
      ``,
      `const [b] = typed({ page: 'number' })`,
    )
    expect(run(src)).toBeNull()
    expect(byHand(src).map((n) => [n.line, n.message.split(' is gone')[0]])).toEqual([
      [2, '`useSearchParams`'],
      [4, '`useTypedSearchParams`'],
    ])
    expect(byHand(`import { useSearchParams } from 'react-router'\nuseSearchParams()\n`)).toEqual([])
  })

  it('points at names of the router that have no import of their own', () => {
    const src = lines(
      `import * as R from '@pyreon/router'`,
      `export { useValidatedSearch, useSearchParams as params, Link } from '@pyreon/router'`,
      `const read: R.SearchValidator = R.lazyValidateSearch(load)`,
      `const a = R.useSearch()`,
    )
    expect(run(src)).toBeNull()
    expect(byHand(src).map((n) => `${n.line} ${n.message.split(':')[0]}`)).toEqual([
      '2 `useValidatedSearch` is `useSearch` now',
      '2 `useSearchParams` is gone',
      '3 `SearchValidator` is `SearchReader` now',
      '3 `lazyValidateSearch` is `lazySearch` now',
    ])
    expect(byHand(`import * as R from 'other-router'\nR.useSearchParams()\n`)).toEqual([])
  })

  it('points at a loader that reads `query` on a route with a `search`', () => {
    const at = (src: string, path?: string) => byHand(src, path).map((n) => n.line)
    expect(at(lines(`export const validateSearch = (raw) => ({ q: raw.q })`, `export const loader = ({ query }) => list(query.page)`), ROUTE)).toEqual([2])
    expect(at(lines(`export const validateSearch = (raw) => ({ q: raw.q })`, `export async function loader(ctx) {`, `  return list(ctx.query.page)`, `}`), ROUTE)).toEqual([3])
    const table = (...l: string[]) => ROUTER + lines(...l)
    expect(at(table(`const r = {`, `  path: '/',`, `  validateSearch: (raw) => ({ q: raw.q }),`, `  loader: ({ query }) => list(query),`, `  loaderKey({ query }) { return query.page },`, `}`))).toEqual([5, 6])
    expect(at(lines(`export const validateSearch = (raw) => ({ q: raw.q })`, `export async function loader(ctx) {`, `  const { params, query } = ctx`, `}`), ROUTE)).toEqual([3])
    // By name: read where it is, pointed at when it is elsewhere.
    expect(at(table(`const load = ({ query }) => query`, `const r = { path: '/', validateSearch: (raw) => ({ q: raw.q }), loader: load }`))).toEqual([2])
    expect(at(table(`import { load, loader } from './load'`, `const r = { path: '/', validateSearch: (raw) => ({ q: raw.q }), loader: load }`, `const s = { path: '/s', validateSearch: (raw) => ({ q: raw.q }), loader }`))).toEqual([2, 2])
    expect(at(lines(`export const validateSearch = (raw) => ({ q: raw.q })`, `const load = (ctx) => ctx.query`, `export { load as loader }`), ROUTE)).toEqual([2])
    expect(at(lines(`export const validateSearch = (raw) => ({ q: raw.q })`, `export { loader } from './load'`), ROUTE)).toEqual([2])
    expect(at(lines(`export const { validateSearch } = rules`, `export const loader = ({ query }) => query`), ROUTE)).toEqual([1, 2])
    expect(at(table(`const load = ({ search }) => search`, `const r = { path: '/', validateSearch: (raw) => ({ q: raw.q }), loader: load }`))).toEqual([])
    // Without a `search` a loader gets `query`, as before.
    expect(at(`export const loader = ({ query }) => list(query.page)\n`, ROUTE)).toEqual([])
    expect(at(lines(`export const validateSearch = (raw) => ({ q: raw.q })`, `export const loader = ({ search }) => list(search.page)`), ROUTE)).toEqual([])
  })

  it.each([
    ['a part of it, later', `(ctx) => { const { query } = ctx }`, 'read the value from'],
    ['another name for it', `({ query: q }) => q`, 'read the value from'],
    ['a quoted name', `({ 'query': q }) => q`, 'read the value from'],
    ['a string in brackets', `(ctx) => ctx['query'].page`, 'read the value from'],
    ['an optional access', `(ctx) => ctx?.query.page`, 'read the value from'],
    ['the rest of it', `({ params, ...rest }) => list(rest)`, 'what gets the context from here'],
    ['the rest of it, later', `(ctx) => { const { params, ...rest } = ctx }`, 'what gets the context from here'],
    ['the context as an argument', `(ctx) => list(ctx)`, 'what gets the context from here'],
    ['a copy of the context', `(ctx) => list({ ...ctx, size: 1 })`, 'what gets the context from here'],
    ['the context in a variable', `(ctx) => { const all = ctx }`, 'what gets the context from here'],
    ['a field by a variable', `(ctx) => ctx[name]`, 'what gets the context from here'],
    ['known fields', `(ctx) => list(ctx.params.id, ctx.signal, ctx['request'], ctx.search)`, null],
    ['parts of it', `({ params, signal }) => list(params.query, signal)`, null],
    ['a function in it with its own', `(ctx) => list(ctx.params, (ctx) => use(ctx.query))`, null],
    ['a field of that name', `(ctx) => list({ ctx: 1 }, own.ctx)`, null],
  ])('points at what a loader does with its context: %s', (_, loader, says) => {
    const said = byHand(lines(`export const validateSearch = (raw) => ({ q: raw.q })`, `export const loader = ${loader}`), ROUTE)
    expect(said).toEqual(says === null ? [] : [{ line: 2, message: expect.stringContaining(says) }])
  })

  it('points at a loader in the server file of a page, which may have a `search`', () => {
    const at = (src: string, path: string) => byHand(src, path).map((n) => `${n.line} ${n.message.split(': ')[1]}`)
    const SERVER = 'src/routes/orders.server.ts'
    const src = lines(`import { db } from '../db'`, `export const serverLoader = async ({ query }) => db.orders(query.page)`)
    expect(at(src, SERVER)).toEqual(['2 when the page next to this file has one, read the value from it'])
    expect(run(src, SERVER)).toBeNull()
    expect(at(src, 'src/routes/orders.ts')).toEqual([])
    expect(at(src, 'src/orders.server.ts')).toEqual([])
    expect(at(`export const serverLoader = ({ params }) => db.query(params.id)\n`, SERVER)).toEqual([])
    // With the check in the same file it is certain.
    expect(at(src + `export const validateSearch = (raw) => ({ q: raw.q })\n`, SERVER)).toEqual(['2 read the value from `search`'])
  })
})
