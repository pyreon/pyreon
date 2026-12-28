// A routed component is called from the route table's file and declared in its own: both must agree on its `params` and,
// for a layout, on the slot that holds the page inside it — whichever file each is in.

import { describe, expect, it } from 'vitest'
import { createModuleIndex } from '../module-index'
import { isKotlincAvailable, isSwiftcAvailable, validateKotlinFiles, validateSwiftFilesWithStubs } from '../validate'
import { transform } from './first-party-plugins'

type Target = 'swift' | 'kotlin'
type Files = Record<string, string>
const TARGETS = ['swift', 'kotlin'] as const

const IMPORTS = "import { Stack, Text } from '@pyreon/primitives'\nimport { createRouter, RouterProvider, RouterView } from '@pyreon/router'\n"

const app = (routes: string, pre = '', name = 'App'): string => `${IMPORTS}${pre}
function ${name}Home() { return <Text>home</Text> }
export function ${name}() {
  const router = createRouter({ routes: [{ path: '/', component: ${name}Home }, ${routes}] })
  return <RouterProvider router={router}><RouterView /></RouterProvider>
}
`

const layout = (name: string, param: string, pre = ''): string =>
  `${IMPORTS}${pre}export function ${name}(props: { params: { ${param}: string } }) { return <Stack><Text>{props.params.${param}}</Text><RouterView /></Stack> }\n`

const NESTED = "{ path: '/t/:team', component: Team, children: [{ path: 'x', component: AppHome }] }"
const TEAM = "import { Team } from './Team'"

/** Compile the build `files` make; the output of each `.tsx` file. */
const build = (files: Files, target: Target): Record<string, { code: string; warnings: readonly string[] }> => {
  const compiledModules = Object.keys(files).filter((file) => file.endsWith('.tsx'))
  const moduleIndex = createModuleIndex({ readModule: (path) => files[path], compiledModules })

  return Object.fromEntries(compiledModules.map((file) => [file, transform(files[file]!, { target, filename: file, moduleIndex })]))
}

/** The declaration line of `Team`, and each call of it. */
const declared = (code: string): string => code.split('\n').find((line) => /^(?:struct|fun) Team\b/.test(line)) ?? ''
const calls = (code: string): string[] => code.split('\n').flatMap((line) => (/^(?:struct|fun) /.test(line) ? [] : (/\bTeam(?:\(params.*|\s*\{.*)$/.exec(line)?.[0] ?? [])))

const SLOT = { swift: 'struct Team<Content: View>: View {', kotlin: 'content: @Composable () -> Unit' }

const call = (target: Target, type = 'TeamParam'): string =>
  target === 'swift' ? `Team(params: ${type}(team: __pyreonParams["team"] ?? ""))` : `Team(params = ${type}(team = __pyreonParams["team"] ?: ""))`

describe('a layout from another file', () => {
  const SHAPES: Record<string, Files> = {
    'imported by name': { '/app/App.tsx': app(NESTED, TEAM), '/app/Team.tsx': layout('Team', 'team') },
    'imported through a barrel': { '/app/App.tsx': app(NESTED, "import { Team } from './layouts'"), '/app/layouts.ts': "export { Team } from './Team'\n", '/app/Team.tsx': layout('Team', 'team') },
    'a default export': { '/app/App.tsx': app(NESTED, "import Team from './Team'"), '/app/Team.tsx': layout('Team', 'team').replace('export function', 'export default function') },
    'named by a hook that makes the router': {
      '/app/App.tsx': `${IMPORTS}import { useAppRouter } from './router'\nexport function App() {\n  const router = useAppRouter()\n  return <RouterProvider router={router}><RouterView /></RouterProvider>\n}\n`,
      '/app/router.ts': `import { createRouter } from '@pyreon/router'\n${TEAM}\nimport { AppHome } from './Home'\nexport function useAppRouter() {\n  const r = createRouter({ routes: [${NESTED}] })\n  return r\n}\n`,
      '/app/Home.tsx': `${IMPORTS}export function AppHome() { return <Text>home</Text> }\n`,
      '/app/Team.tsx': layout('Team', 'team'),
    },
  }
  for (const [label, files] of Object.entries(SHAPES)) {
    it.each(TARGETS)(`${label}: takes its params and the page inside it (%s)`, (target) => {
      const out = build(files, target)
      expect(declared(out['/app/Team.tsx']!.code)).toContain(SLOT[target])
      expect(out['/app/Team.tsx']!.code).toContain('content()')
      expect(calls(out['/app/App.tsx']!.code)).toEqual([`${call(target)} { AppHome() }`, `${call(target)} ${target === 'swift' ? '{ EmptyView() }' : '{}'}`])
      expect(Object.values(out).flatMap((r) => r.warnings)).toEqual([])
    })
  }

  it.each(TARGETS)('is a layout for a file whose own table shows it as a page (%s)', (target) => {
    const out = build(
      { '/app/App.tsx': app("{ path: '/t/:team', component: Team }", TEAM), '/app/Other.tsx': app(NESTED.replace('AppHome', 'OtherHome'), TEAM, 'Other'), '/app/Team.tsx': layout('Team', 'team') },
      target,
    )
    expect(calls(out['/app/App.tsx']!.code)).toEqual([`${call(target)} ${target === 'swift' ? '{ EmptyView() }' : '{}'}`])
  })

  it.each(TARGETS)('without a route table around it, a component has no slot (%s)', (target) => {
    const out = build({ '/app/App.tsx': app("{ path: '/t/:team', component: Team }", TEAM), '/app/Team.tsx': layout('Team', 'team') }, target)
    expect(declared(out['/app/Team.tsx']!.code)).not.toContain(SLOT[target])
    expect(calls(out['/app/App.tsx']!.code)).toEqual([call(target)])
  })
})

describe('the `params` of a component from another file have the name that file gives them', () => {
  const TYPE = 'type Place = { team: string }\n'
  const CARD = 'export function Card(props: { of: { team: string } }) { return <Text>{props.of.team}</Text> }\n'
  const NAMES: Record<string, [Files, string]> = {
    'a type it names': [{ '/app/App.tsx': app(NESTED, TEAM), '/app/Team.tsx': layout('Team', 'team', `export ${TYPE}`).replace('params: { team: string }', 'params: Place') }, 'Place'],
    'a type of the same shape beside it': [{ '/app/App.tsx': app(NESTED, TEAM), '/app/Team.tsx': layout('Team', 'team', TYPE) }, 'Place'],
    'a prop of the same shape before it': [{ '/app/App.tsx': app(NESTED, TEAM), '/app/Team.tsx': layout('Team', 'team', CARD) }, 'CardOf'],
    'a type of the same shape in the route table\'s file': [{ '/app/App.tsx': app(NESTED, `${TEAM}\n${TYPE}`), '/app/Team.tsx': layout('Team', 'team') }, 'TeamParam'],
  }
  for (const [label, [files, type]] of Object.entries(NAMES)) {
    it.each(TARGETS)(`${label} (%s)`, (target) => {
      const out = build(files, target)
      expect(out['/app/Team.tsx']!.code).toMatch(new RegExp(`\\bparams: ${type}\\b`))
      expect(calls(out['/app/App.tsx']!.code)[0]).toBe(`${call(target, type)} { AppHome() }`)
    })
  }
})

describe('an optional parameter', () => {
  const page = (path: string, params: string): string =>
    app(`{ path: '${path}', component: Team }`, `function Team(props: { params: { ${params} } }) { return <Text>{props.params.id ?? 'none'}</Text> }`)

  it.each(TARGETS)('is what the path has, or absent, as on the web (%s)', (target) => {
    const out = build({ '/app/App.tsx': page('/t/:id?/:n?/:on?', 'id?: string; n?: number; on?: boolean; other?: string') }, target)['/app/App.tsx']!
    expect(calls(out.code)).toEqual([
      target === 'swift'
        ? 'Team(params: TeamParam(id: __pyreonParams["id"], n: __pyreonParams["n"].flatMap { Int($0) }, on: __pyreonParams["on"].map { $0 == "true" }, other: nil))'
        : 'Team(params = TeamParam(id = __pyreonParams["id"], n = __pyreonParams["n"]?.toLongOrNull(), on = __pyreonParams["on"]?.let { it == "true" }, other = null))',
    ])
    expect(out.warnings).toEqual([])
  })

  it.each(TARGETS)('of a child is absent in the layout\'s own page (%s)', (target) => {
    const table = "{ path: '/t', component: Team, children: [{ path: ':id?', component: AppHome }] }"
    const shell = "function Team(props: { params: { id?: string } }) { return <Stack><Text>{props.params.id ?? 'none'}</Text><RouterView /></Stack> }"
    const lines = calls(build({ '/app/App.tsx': app(table, shell) }, target)['/app/App.tsx']!.code)
    expect(lines).toHaveLength(2)
    expect(lines.join('\n')).toContain(target === 'swift' ? 'TeamParam(id: nil)' : 'TeamParam(id = null)')
    expect(lines.join('\n')).toContain(target === 'swift' ? 'TeamParam(id: __pyreonParams["id"])' : 'TeamParam(id = __pyreonParams["id"])')
  })

  it.each(TARGETS)('a field a path cannot hold is named (%s)', (target) => {
    const { warnings } = build({ '/app/App.tsx': page('/t/:id', 'id: string; tags: string[]') }, target)['/app/App.tsx']!
    expect(warnings).toEqual([expect.stringMatching(/route "\/t\/:id": `Team` declares `params\.tags` with a type a path cannot hold, so the native build fails\. .*declare it as `string`/)])
  })
})

describe('the files of one build compile together', () => {
  const FILES: Files = {
    '/app/App.tsx': app(
      "{ path: '/t/:team', component: Team, children: [{ path: 'i/:n', component: Inner, children: [{ path: 'x/:id?', component: Leaf }] }] }, { path: '/leaf/:id?', component: Leaf }",
      `${TEAM}\nimport { Inner } from './Inner'\nimport { Leaf } from './Leaf'`,
    ),
    '/app/Team.tsx': layout('Team', 'team', 'type Place = { team: string }\n'),
    '/app/Inner.tsx': layout('Inner', 'n'),
    '/app/Leaf.tsx': `${IMPORTS}export function Leaf(props: { params: { id?: string; page?: number; on?: boolean } }) { return <Text>{props.params.id ?? 'none'}</Text> }\n`,
  }
  const outputs = (target: Target): string[] => Object.values(build(FILES, target)).map((r) => r.code)

  it.skipIf(!isSwiftcAvailable())('swiftc', () => {
    const verdict = validateSwiftFilesWithStubs(outputs('swift'))
    expect(verdict.ok, verdict.ok ? '' : String(verdict.error)).toBe(true)
  }, 180_000)

  it.skipIf(!isKotlincAvailable())('kotlinc', () => {
    const verdict = validateKotlinFiles(outputs('kotlin'))
    expect(verdict.ok, verdict.ok ? '' : String(verdict.error)).toBe(true)
  }, 180_000)
})
