// CommonJS behind an installed `@pyreon/*` package, on a dev server. Vite converts what the app imports, and not what a package in
// `node_modules` imports: the browser gets `exports.bind = …` and reports that there is no export named 'bind'.
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createServer } from 'vite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CLIENT_COMMONJS, clientCommonjs } from '../client-commonjs'
import pyreon from '../index'
import { packageDir } from '../installed-packages'
import { bareSpecifierPackage, readPackageJson } from '../optional-peers'

const PACKAGES = resolve(import.meta.dirname, '../../../..')
const DND = join(PACKAGES, 'fundamentals/dnd')

let app: string

const write = (path: string, content: unknown): void => {
  mkdirSync(dirname(join(app, path)), { recursive: true })
  writeFileSync(join(app, path), typeof content === 'string' ? content : JSON.stringify(content))
}

const install = (path: string, manifest: object = {}): void => write(`${path}/package.json`, { version: '1.0.0', ...manifest })

beforeEach(() => {
  app = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-client-commonjs-')))
})

afterEach(() => rmSync(app, { recursive: true, force: true }))

it('the drag library reaches the browser as a module', async () => {
  // The real library, imported by a package that is installed and not linked, as npm leaves it.
  mkdirSync(join(app, 'node_modules'))
  symlinkSync(join(DND, 'node_modules/@atlaskit'), join(app, 'node_modules/@atlaskit'), 'dir')
  install('node_modules/@pyreon/dnd', { name: '@pyreon/dnd', type: 'module', main: 'index.js' })
  write('node_modules/@pyreon/dnd/index.js', "export { draggable } from '@atlaskit/pragmatic-drag-and-drop/adapter/element-adapter'\n")
  write('package.json', { name: 'app', type: 'module', dependencies: { '@pyreon/dnd': '1.0.0' } })
  write('entry.js', "import '@pyreon/dnd'\n")
  const server = await createServer({ root: app, configFile: false, logLevel: 'silent', plugins: [pyreon()], server: { middlewareMode: true, ws: false, fs: { strict: false } } })
  try {
    const adapter = join(packageDir('@atlaskit/pragmatic-drag-and-drop', DND)!, 'dist/esm/adapter/element-adapter.js')
    const sent = await server.transformRequest(`/@fs${adapter}`)
    const from = /import .* from "([^"]*bind-event-listener[^"]*)"/.exec(sent!.code)?.[1]
    expect(from).toContain('/.vite/deps/')
  } finally {
    await server.close()
  }
})

describe('which ids', () => {
  it('none for an app without such a package', () => {
    install('node_modules/@pyreon/core')
    write('package.json', { dependencies: { '@pyreon/core': '1.0.0' } })
    expect(clientCommonjs(app)).toEqual([])
  })

  it('an optional peer only when it is installed', () => {
    install('node_modules/@pyreon/document')
    install('node_modules/exceljs')
    write('package.json', { dependencies: { '@pyreon/document': '1.0.0' } })
    expect(clientCommonjs(app)).toEqual(['@pyreon/document > exceljs'])
  })

  // pnpm links only what the app declares: from its folder there is a way to dnd only through meta.
  it('through the package that brought it along', () => {
    install('node_modules/@pyreon/meta', { dependencies: { '@pyreon/dnd': '1.0.0' } })
    install('node_modules/@pyreon/meta/node_modules/@pyreon/dnd')
    install('node_modules/@pyreon/meta/node_modules/@atlaskit/pragmatic-drag-and-drop')
    install('node_modules/@pyreon/meta/node_modules/bind-event-listener')
    write('package.json', { dependencies: { '@pyreon/meta': '1.0.0' } })
    expect(clientCommonjs(app)).toEqual(['@pyreon/meta > @pyreon/dnd > @atlaskit/pragmatic-drag-and-drop > bind-event-listener'])
  })

  // `zero()` keeps such a package out of the optimizer as well: see `vite-plugin-config.test.ts` in `@pyreon/zero`.
  it('through no name in the package.json of the app', () => {
    install('node_modules/@pyreon/dnd')
    install('node_modules/@atlaskit/pragmatic-drag-and-drop')
    install('node_modules/bind-event-listener')
    write('apps/web/package.json', { dependencies: { '@acme/ui': '1.0.0' } })
    expect(clientCommonjs(join(app, 'apps/web'))).toEqual(['@pyreon/dnd > @atlaskit/pragmatic-drag-and-drop > bind-event-listener'])
  })
})

// Another user's folder above the project must not stop the dev server.
it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('a folder that may not be read is passed over', () => {
  install('apps/web/node_modules/@pyreon/document')
  install('apps/web/node_modules/exceljs')
  const locked = join(app, 'node_modules/@pyreon')
  mkdirSync(locked, { recursive: true })
  chmodSync(locked, 0o000)
  try {
    expect(() => readdirSync(locked)).toThrow('EACCES')
    expect(clientCommonjs(join(app, 'apps/web'))).toEqual(['@pyreon/document > exceljs'])
  } finally {
    chmodSync(locked, 0o700)
  }
})

interface Manifest {
  name: string
  private?: boolean
  dependencies?: object
  peerDependencies?: object
}

/** Our packages that run in a browser, with their folders. */
function browserPackages(): { dir: string; pkg: Manifest }[] {
  const browser = new Set((JSON.parse(readFileSync(join(PACKAGES, '../.agents/rules/browser-packages.json'), 'utf8')) as { packages: string[] }).packages)
  // Its workbench is a page, though the package is a tool.
  browser.add('@pyreon/atlas')

  return readdirSync(PACKAGES)
    .map((group) => join(PACKAGES, group))
    .flatMap((group) => (statSync(group).isDirectory() ? readdirSync(group).map((folder) => join(group, folder)) : []))
    .map((dir) => ({ dir, pkg: readPackageJson(join(dir, 'package.json')) as Manifest | undefined }))
    .filter((found): found is { dir: string; pkg: Manifest } => found.pkg !== undefined && browser.has(found.pkg.name))
}

// Vite answers 500 for a file with an `import()` that leads nowhere, and the whole page stays empty. For an optional peer it sends a
// module that throws, so only what needs the library fails.
it('a package loads no library that it does not declare', () => {
  const loads = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true, recursive: true })
      .filter((file) => file.isFile() && file.name.endsWith('.js'))
      .flatMap((file) => [...readFileSync(join(file.parentPath, file.name), 'utf8').matchAll(/\bimport\(\s*(?:\/\*.*?\*\/\s*)?"([^".:][^":]*)"\s*\)/g)].map((m) => bareSpecifierPackage(m[1]!)!))
  const published = browserPackages().filter(({ pkg }) => !pkg.private)
  const undeclared = published.flatMap(({ dir, pkg }) => {
    const declared = new Set([pkg.name, ...Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies })])

    return [...new Set(loads(join(dir, 'lib')))].filter((name) => !declared.has(name) && !name.startsWith('@pyreon/')).map((name) => `${pkg.name} > ${name}`)
  })
  expect(undeclared).toEqual([])
})

it('Mermaid is in the list', () => {
  // It is not installed in this repository, so the search below cannot meet the CommonJS behind its version 11.
  install('node_modules/@pyreon/zero-content')
  install('node_modules/mermaid')
  expect(clientCommonjs(app)).toEqual(['@pyreon/zero-content > mermaid'])
})

it('a page with zero-content opens without Mermaid and KaTeX', async () => {
  // The built package, installed and not linked. What it imports comes from its workspace folder, where neither library is.
  const content = join(PACKAGES, 'zero/zero-content')
  const installed = join(app, 'node_modules/@pyreon/zero-content')
  for (const part of ['package.json', 'lib']) cpSync(join(content, part), join(installed, part), { recursive: true })
  symlinkSync(join(content, 'node_modules'), join(installed, 'node_modules'), 'dir')
  write('package.json', { name: 'app', type: 'module', dependencies: { '@pyreon/zero-content': '1.0.0' } })
  const server = await createServer({ root: app, configFile: false, logLevel: 'silent', plugins: [pyreon()], server: { middlewareMode: true, ws: false, fs: { strict: false } } })
  try {
    const sent = (await server.transformRequest('/node_modules/@pyreon/zero-content/lib/index.js'))!.code
    for (const library of ['katex', 'mermaid']) {
      const id = new RegExp(`import\\([^)]*"/@id/([^"]*${library}[^"]*)"`).exec(sent)?.[1]
      expect((await server.transformRequest(id!))!.code).toMatch(new RegExp(`"${library}"[^]*throw new Error`))
    }
  } finally {
    await server.close()
  }
})

// The list is written by hand. This follows the dependencies of every package that runs in a browser, so a new CommonJS one is named here.
it('the list has every CommonJS library behind a package for the browser', () => {
  const elsewhere = [
    // Nothing of them is on a page.
    '@pyreon/lathe',
    '@pyreon/test-utils',
    // For the build and the server.
    '@pyreon/atlas > happy-dom',
    '@pyreon/zero > @capsizecss/unpack',
    '@pyreon/zero > sharp',
    '@pyreon/zero-content > remark-directive',
    '@pyreon/zero-content > remark-frontmatter',
    '@pyreon/zero-content > remark-mdx',
    '@pyreon/zero-content > yaml',
    // Published as one bundle, with these inside.
    '@pyreon/query > @tanstack/query-devtools',
  ]
  const isModule = (pkg: ReturnType<typeof readPackageJson>): boolean =>
    pkg?.type === 'module' || typeof pkg?.module === 'string' || /"(?:import|module)":/.test(JSON.stringify(pkg?.exports ?? {}))
  const found: string[] = []
  const visit = (names: object | undefined, from: string, way: string, seen: Set<string>): void => {
    for (const name of Object.keys(names ?? {})) {
      const dir = /^(?:@pyreon|@types)\/|^(?:vite|vitest|typescript)$/.test(name) ? undefined : packageDir(name, from)
      if (!dir || seen.has(dir)) continue
      seen.add(dir)
      const pkg = readPackageJson(join(dir, 'package.json'))
      if (isModule(pkg)) visit(pkg?.dependencies as object | undefined, dir, `${way} > ${name}`, seen)
      else found.push(`${way} > ${name}`)
    }
  }
  for (const { dir, pkg } of browserPackages()) visit({ ...pkg.dependencies, ...pkg.peerDependencies }, dir, pkg.name, new Set())
  // An id that is converted takes along what is behind it. It may name a file of the package: `pdfmake/build/pdfmake`.
  const packages = (id: string): string => id.split(' > ').map(bareSpecifierPackage).join(' > ')
  const listed = Object.entries(CLIENT_COMMONJS).flatMap(([name, ids]) => ids.map((id) => `${name} > ${packages(id)}`))
  const isKnown = (way: string): boolean => [...listed, ...elsewhere].some((id) => `${way} > `.startsWith(`${id} > `))
  expect(found.length).toBeGreaterThan(5)
  expect(found.filter((way) => !isKnown(way))).toEqual([])
})
