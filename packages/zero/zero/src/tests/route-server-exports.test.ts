import { parseSync } from 'oxc-parser'
import { describe, expect, it } from 'vitest'
import { detectRouteExports } from '../fs-router'
import { ROUTE_EXPORT_NAMES, ROUTE_EXPORTS, SERVER_ROUTE_EXPORTS } from '../route-exports'
import { withoutServerExports } from '../route-server-exports'

/** What the browser gets of `code`, with the blanks out: only the code that is left. */
function browser(code: string, file = 'src/routes/members/_layout.tsx'): string {
  const out = withoutServerExports(code, file) ?? code
  // Same length and the same line breaks: every position stays where it was.
  expect(out.length).toBe(code.length)
  expect(out.split('\n').map((line) => line.length)).toEqual(code.split('\n').map((line) => line.length))
  const parsed = parseSync(file, out, { sourceType: 'module', lang: 'tsx' })
  expect(parsed.errors).toEqual([])

  return out
    .split('\n')
    .map((line) => line.replace(/^;?\s+$|^;$/, '').trimEnd())
    .filter(Boolean)
    .join('\n')
}

const PAGE = 'export default function Page() { return <p>page</p> }'

describe('the list of route exports', () => {
  it('has every export a route file is read for', () => {
    const flags = Object.keys(detectRouteExports('')).filter((key) => key.startsWith('has'))
    const names = flags.map((flag) => flag.charAt(3).toLowerCase() + flag.slice(4))
    // The two components a file exports are not in the list; `prefetchLoader` has no flag, only a value.
    const listed = [...names.filter((name) => !['default', 'layoutExport'].includes(name)), 'prefetchLoader']
    expect(listed.toSorted()).toEqual([...ROUTE_EXPORT_NAMES].toSorted())
  })

  it('leaves the browser everything it runs or reads', () => {
    expect([...SERVER_ROUTE_EXPORTS].toSorted()).toEqual(['getStaticPaths', 'middleware', 'og'])
    expect(ROUTE_EXPORTS.loader).toBe('both')
    expect(ROUTE_EXPORTS.guard).toBe('both')
    expect(ROUTE_EXPORTS.action).toBe('both')
  })
})

describe('a route file in the browser', () => {
  it('has no gate and no import of the gate', () => {
    const code = [
      "import { requireUser } from '@pyreon/zero/session'",
      "import { RouterView } from '@pyreon/router'",
      "export const middleware = requireUser({ redirectTo: '/login' })",
      'export function layout() { return <RouterView /> }',
    ].join('\n')
    expect(browser(code)).toBe(
      ["import { RouterView } from '@pyreon/router'", 'export function layout() { return <RouterView /> }'].join('\n'),
    )
  })

  it('has no path list and no OG image', () => {
    const code = [
      "import { db } from '../db'",
      "import { card } from '../og-card'",
      'export async function getStaticPaths() { return db.posts() }',
      "export const og = card('Posts')",
      PAGE,
    ].join('\n')
    expect(browser(code)).toBe(PAGE)
  })

  it('keeps the loader, the guard and the action', () => {
    const code = [
      "import { a, b, c, d } from '../all'",
      'export const loader = () => a()',
      'export const guard = () => b()',
      'export const action = c()',
      'export const middleware = d()',
      PAGE,
    ].join('\n')
    expect(browser(code)).toContain('import { a, b, c    } from')
    expect(browser(code)).toContain('export const loader = () => a()')
    expect(browser(code)).toContain('export const guard = () => b()')
    expect(browser(code)).toContain('export const action = c()')
    expect(browser(code)).not.toContain('d()')
  })

  it.each([
    ['one of several in a statement', 'export const a = 1, middleware = gate(), b = 2', /^export const a = 1 +, b = 2$/m],
    ['the first of a statement', 'export const middleware = gate(), b = 2', /^export const +b = 2$/m],
    ['the last of a statement', 'export const a = 1, middleware = gate()', /^export const a = 1$/m],
  ])('%s', (_name, statement, left) => {
    const out = browser(["import { gate } from './gate'", statement, PAGE].join('\n'))
    expect(out).toMatch(left)
    expect(out).not.toContain('gate')
  })

  it.each([
    ['a function', 'export async function middleware(ctx) { return gate(ctx) }'],
    ['a list', 'const middleware = gate()\nexport { middleware }'],
    ['a list with another name', 'const admin = gate()\nexport { admin as middleware }'],
    ['a list with a comma at its end', 'const admin = gate()\nexport { admin as middleware, }'],
    ['a string name', "const admin = gate()\nexport { admin as 'middleware' }"],
    ['a pattern', 'export const { middleware } = gate()'],
    ['a typed one', 'export const middleware: Middleware = gate() satisfies Middleware'],
    ['a class', 'export class middleware extends gate {}'],
  ])('is without the gate written as %s', (_name, statement) => {
    expect(browser(["import { gate } from './gate'", statement, PAGE].join('\n'))).toBe(PAGE)
  })

  it.each([
    ["export { middleware } from './gate'"],
    ["export { admin as middleware } from './gate'"],
    ["export * as middleware from './gate'"],
    ["export { middleware, type Gate } from './gate'"],
  ])('does not load the module of %s', (statement) => {
    expect(browser([statement, PAGE].join('\n'))).toBe(PAGE)
  })

  it('keeps the other names of a re-export', () => {
    expect(browser(["export { loader, middleware } from './shared'", PAGE].join('\n'))).toBe(
      ["export { loader             } from './shared'", PAGE].join('\n'),
    )
    expect(browser(["export { middleware, loader } from './shared'", PAGE].join('\n'))).toBe(
      ["export {             loader } from './shared'", PAGE].join('\n'),
    )
  })

  it('loses the helpers only the gate used, and what they used', () => {
    const code = [
      "import { connect } from '../db'",
      "import { log } from '../log'",
      "import { title } from '../title'",
      'const db = connect(process.env.DB)',
      'function isAdmin(id) { log(id); return db.admins.has(id) }',
      'export const middleware = (ctx) => isAdmin(ctx.id) ? undefined : new Response(null, { status: 403 })',
      'export default function Page() { return <p>{title}</p> }',
    ].join('\n')
    expect(browser(code)).toBe(
      ["import { title } from '../title'", 'export default function Page() { return <p>{title}</p> }'].join('\n'),
    )
  })

  it('keeps a helper the page uses too', () => {
    const code = [
      "import { ROLES } from '../roles'",
      "import { check } from '../check'",
      'const isAdmin = (role) => ROLES.includes(role)',
      'export const middleware = (ctx) => check(isAdmin(ctx.role))',
      'export default function Page(props) { return <p>{isAdmin(props.role)}</p> }',
    ].join('\n')
    const out = browser(code)
    expect(out).toContain("import { ROLES } from '../roles'")
    expect(out).toContain('const isAdmin =')
    expect(out).not.toContain('check')
  })

  it('keeps a gate the page itself uses', () => {
    const code = [
      "import { gate } from './gate'",
      'export const middleware = gate()',
      'export default function Page() { return <p>{middleware.name}</p> }',
    ].join('\n')
    expect(withoutServerExports(code, 'page.tsx')).toBeNull()
  })

  it('keeps a gate the page uses, exported by a list', () => {
    const code = ['const gate = open()', 'export { gate as middleware }', 'export default () => gate.name'].join('\n')
    expect(withoutServerExports(code, 'page.tsx')).toBeNull()
  })

  it('keeps a helper of the gate that is exported under another name', () => {
    const code = [
      "import { check } from '../check'",
      'const load = () => 1',
      'export const middleware = () => check(load())',
      'export { load as loader }',
      PAGE,
    ].join('\n')
    expect(browser(code)).toBe(['const load = () => 1', 'export { load as loader }', PAGE].join('\n'))
  })

  it('does not take a name of another module for its own', () => {
    const code = ["export { admin as middleware } from './gate'", 'const admin = 1', 'export default () => admin'].join('\n')
    expect(browser(code)).toBe(['const admin = 1', 'export default () => admin'].join('\n'))
  })

  it('keeps a pattern that also declares something for the browser', () => {
    const code = ['export const { middleware, loader } = route()', PAGE].join('\n')
    expect(withoutServerExports(code, 'page.tsx')).toBeNull()
  })

  it('keeps every line of the rest in its place', () => {
    const code = [
      'import {',
      '  gate,',
      "} from './gate'",
      '',
      'export const middleware = gate({',
      "  redirectTo: '/login',",
      '})',
      PAGE,
    ]
    expect(browser(code.join('\n'))).toBe(PAGE)
    expect(withoutServerExports(code.join('\r\n'), 'page.tsx')?.split('\r\n')).toHaveLength(code.length)
  })

  it('keeps an import without names, and one nothing used before', () => {
    const code = [
      "import './members.css'",
      "import { unused } from './unused'",
      "import { gate } from './gate'",
      'const started = Date.now()',
      'export const middleware = gate()',
      PAGE,
    ].join('\n')
    expect(browser(code)).toBe(
      ["import './members.css'", "import { unused } from './unused'", 'const started = Date.now()', PAGE].join('\n'),
    )
  })

  it.each([
    ['a call', 'const stats = init(env.KEY)'],
    ['a timer', 'const timer = setInterval(() => connect(env), 1000)'],
    ['a pattern', 'const { stop } = start(env)'],
    ['a class', 'class Stats extends Base { static key = env.KEY }'],
    ['a default in a pattern of a function', 'const { size = init(env) } = () => {}'],
    ['a call of a helper', 'const key = () => env.KEY\nconst stats = init(key())'],
    ['a call with the gate', 'const seen = init(middleware)'],
  ])('keeps what %s uses that runs although nothing refers to it', (_name, statement) => {
    const code = ["import { env } from '../env'", 'const open = gate(env)', 'export const middleware = open', statement, PAGE].join('\n')
    const out = browser(code)
    expect(out).toContain("import { env } from '../env'")
    expect(out).toContain(statement)
    expect(out.includes('middleware')).toBe(statement.includes('middleware'))
  })

  it.each([['function dead() { return env.KEY }'], ['const dead = () => env.KEY'], ['const dead = function () { return env.KEY }']])(
    'does not load a module for a function nobody calls: %s',
    (statement) => {
      const code = ["import { env } from '../env'", 'export const middleware = gate(env)', statement, PAGE].join('\n')
      expect(browser(code)).toBe([statement, PAGE].join('\n'))
    },
  )

  it('leaves no code that runs without what it uses, whatever refers to what', () => {
    // A generator of its own (mulberry32), so that a failure comes back.
    let seed = 0
    const random = (below: number): number => {
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

      return ((t ^ (t >>> 14)) >>> 0) % below
    }
    const shapes = [
      (name: string, uses: string) => `const ${name} = run(() => [${uses}])`,
      (name: string, uses: string) => `const { ${name} } = { ${name}: run(() => [${uses}]) }`,
      (name: string, uses: string) => `const ${name} = () => [${uses}]`,
      (name: string, uses: string) => `function ${name}() { return [${uses}] }`,
      (name: string, uses: string) => `class ${name} { static all = run(() => [${uses}]) }`,
    ]
    /** Calls what it gets, and what that returns: the names in it are read. */
    const run = (value: unknown, depth = 0): unknown => {
      if (Array.isArray(value)) for (const one of value) run(one, depth)
      else if (typeof value === 'function' && !String(value).startsWith('class') && depth < 9) run((value as () => unknown)(), depth + 1)

      return value
    }
    let taken = 0
    for (let file = 0; file < 2000; file++) {
      const names = Array.from({ length: 2 + random(7) }, (_, i) => `n${i}`)
      // Each uses only names above it, so that nothing is read before it is there.
      const lines = names.map((name, i) => {
        const uses = names.slice(0, i).filter(() => random(3) === 0)

        return i < 2 && random(2) ? `import ${name} from './${name}'` : (shapes[random(shapes.length)] as (typeof shapes)[0])(name, uses.join(', '))
      })
      const some = (): string => names.filter(() => random(4) === 0).join(', ')
      lines.push(`export const middleware = run(() => [${some()}])`, `export default function Page() { return [${some()}] }`)
      const code = lines.join('\n')
      const out = withoutServerExports(code, 'page.ts')
      if (out === null) continue
      taken++
      const body = out
        .replace(/^import (n\d).*$/gm, 'const $1 = 1')
        .replace('export default function Page', 'function Page')
        .replace('export const middleware', 'const middleware')
      expect(() => new Function('run', `${body}\nreturn run(Page)`)(run), code).not.toThrow()
      expect(out, code).not.toContain('middleware')
    }
    expect(taken).toBe(2000)
  })

  it.each([
    ['its default name', "import gate, { title } from './x'", /^import +\{ title \} from '\.\/x'$/m],
    ['its names in braces', "import title, { gate, } from './x'", /^import title, \{ +\} from '\.\/x'$/m],
    ['its first name', "import { gate, title } from './x'", /^import \{ +title \} from '\.\/x'$/m],
    ['its renamed one', "import { title, a as gate } from './x'", /^import \{ title +\} from '\.\/x'$/m],
    ['its namespace', "import title, * as gate from './x'", /^import title +from '\.\/x'$/m],
  ])('an import loses %s', (_name, statement, left) => {
    const code = [statement, 'export const middleware = gate()', 'export default () => <p>{title}</p>'].join('\n')
    expect(browser(code)).toMatch(left)
  })

  it.each([
    ['a row of slashes', '/'.repeat(20_000)],
    ['many comments', '/**/'.repeat(5000)],
    ['many lines of slashes', `${'/'.repeat(80)}\n`.repeat(200)],
  ])('reads %s after a name at once', (_name, comment) => {
    const rest = ['export const middleware = gate()', 'export default () => <p>{title}</p>']
    const started = performance.now()
    // Without a comma after it, and with one.
    const last = [`import title, { gate ${comment}`, "} from './x'", ...rest].join('\n')
    expect(withoutServerExports(last, 'page.tsx')).toMatch(/^import title, \{ {6}\S/)
    const first = [`import { gate ${comment}`, ", title } from './x'", ...rest].join('\n')
    expect(withoutServerExports(first, 'page.tsx')).toMatch(/^import \{\s+title \} from/)
    expect(performance.now() - started).toBeLessThan(2000)
  })

  it('does not load a module for its types', () => {
    const code = [
      "import { gate, type GateOptions } from './gate'",
      "import type { Middleware } from '@pyreon/server'",
      'const options: GateOptions = {}',
      'export const middleware: Middleware = gate(options)',
      PAGE,
    ].join('\n')
    expect(browser(code)).toBe(["import type { Middleware } from '@pyreon/server'", PAGE].join('\n'))
  })

  it('does not take a type for a use of the value', () => {
    const code = [
      "import { gate } from './gate'",
      'export const middleware = gate()',
      'type Gate = typeof gate',
      'interface Props { gate: ReturnType<typeof gate> }',
      'export default function Page(props: Props) { return <p>{(props.gate as Gate).name}</p> }',
    ].join('\n')
    expect(browser(code)).not.toContain('import')
  })

  it('does not take the name of a property for a use of the value', () => {
    const code = [
      "import { gate } from './gate'",
      'export const middleware = gate()',
      'export default function Page(props) { return <p gate="x" title={props.gate}>{{ gate: 1, middleware: 2 }.gate}</p> }',
    ].join('\n')
    expect(browser(code)).not.toContain('import')
  })

  it('takes a short property and a computed one for a use', () => {
    const code = [
      "import { gate, key } from './gate'",
      'export const middleware = gate(key)',
      'export default (props) => <p title={props[key]}>{{ gate }}</p>',
    ].join('\n')
    expect(browser(code)).toContain("import { gate, key } from './gate'")
  })

  it('does not join the lines around what it takes out', () => {
    const code = ['const start = begin', 'export const middleware = gate;', '(() => {})()', PAGE].join('\n')
    const out = withoutServerExports(code, 'page.tsx') as string
    const body = parseSync('page.tsx', out, { sourceType: 'module', lang: 'tsx' }).program.body
    expect(body.filter((statement) => statement.type === 'ExpressionStatement')).toHaveLength(1)
  })

  it.each([
    ['export default Page'],
    ['export { Page as default }'],
    ["export { default } from './page'"],
    ['export { Page as layout }'],
    ['export const layout = Page'],
  ])('knows a route by %s', (component) => {
    const code = ["import { gate } from './gate'", 'const Page = () => null', 'export const middleware = gate()', component]
    expect(browser(code.join('\n'))).not.toContain('gate')
  })

  it('leaves a helper that lies next to the routes whole', () => {
    const code = "import { card } from '../og-card'\nexport const og = card('Posts')\nexport const middleware = 1"
    expect(withoutServerExports(code, 'src/routes/posts/shared.ts')).toBeNull()
  })

  it('leaves a file without server exports, or one that does not parse, to the others', () => {
    expect(withoutServerExports(PAGE, 'page.tsx')).toBeNull()
    expect(withoutServerExports("// middleware\nexport const loader = () => 'og'", 'page.ts')).toBeNull()
    expect(withoutServerExports('export const middleware = (', 'page.tsx')).toBeNull()
    expect(withoutServerExports(`export const middleware = 1\nconst title: string;\n${PAGE}`, 'page.tsx')).toBeNull()
  })

  it('reads JSX in a .js file', () => {
    const code = ["import { gate } from './gate'", 'export const middleware = gate()', PAGE].join('\n')
    expect(browser(code, 'page.js')).toBe(PAGE)
  })
})
