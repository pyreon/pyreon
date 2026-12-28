#!/usr/bin/env bun
/**
 * check-client-bundle-node-imports — a published entry that a browser may load
 * must not reach a `node:` module.
 *
 * A static `node:` import anywhere in an entry's module graph stops the page:
 * the dev server serves modules whole, so tree shaking does not help, and one
 * module that fails to load takes every importer with it.
 *
 * ## What it checks
 *
 * Every entry (`exports`) of every published package, as a browser resolves
 * it: the `browser` condition, else the source. The walk follows relative
 * imports AND imports of other `@pyreon/*` packages, because the entry that
 * breaks is usually clean itself (`@pyreon/zero/session` → `@pyreon/server` →
 * `@pyreon/runtime-server` → `node:async_hooks`). Type imports are erased and
 * not followed; neither are dynamic imports (they run only when called) and
 * packages from outside the workspace.
 *
 * An entry that reaches a `node:` module fails unless `NOT_FOR_BROWSERS` names
 * it. A new entry is therefore checked without being listed anywhere, and an
 * entry in the list that no longer reaches one fails too, so the list stays
 * true.
 *
 * Run:
 *   bun run check-client-bundle-node-imports         # exit non-zero on violations
 *   bun run check-client-bundle-node-imports --json  # machine-readable
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'
import { parseSync } from 'oxc-parser'

const REPO_ROOT = resolve(import.meta.dirname, '..')

/**
 * Entries that only a server, a build or a command line loads, with what they
 * are for. An entry with a hook or a component does not belong here: give its
 * module imports that do not reach `node:` (`@pyreon/server/internal-shared`).
 */
export const NOT_FOR_BROWSERS: Readonly<Record<string, string>> = {
  '@pyreon/atlas': 'the workbench server and its plugins',
  '@pyreon/atlas/auto': 'reads component files',
  '@pyreon/atlas/cli': 'command line',
  '@pyreon/atlas/dev': 'the workbench server',
  '@pyreon/atlas/discover': 'reads the workspace',
  '@pyreon/atlas/plugins': 'run by the workbench server',
  '@pyreon/charts/native-plugin': 'native build',
  '@pyreon/cli': 'command line',
  '@pyreon/code/native-plugin': 'native build',
  '@pyreon/compiler': 'runs in a build',
  '@pyreon/compiler/analyze': 'runs in a build',
  '@pyreon/compiler/audits': 'reads project files',
  '@pyreon/compiler/build-output': 'reads the package.json of a folder, for tools that walk a project',
  '@pyreon/head/ssr': 'renders the head on the server',
  '@pyreon/http/server': 'the request of the active server render',
  '@pyreon/lathe/cli': 'command line',
  '@pyreon/lathe/vite': 'Vite plugin',
  '@pyreon/lint': 'reads project files',
  '@pyreon/lint/cli': 'command line',
  '@pyreon/lint/internal': 'reads project files',
  '@pyreon/lint/lint-worker': 'worker thread of the command line',
  '@pyreon/loom': 'reads the workspace',
  '@pyreon/loom/cli': 'command line',
  '@pyreon/loom/core': 'reads the workspace',
  '@pyreon/loom/dev': 'the observatory server',
  '@pyreon/mcp': 'MCP server',
  '@pyreon/native-cli': 'command line',
  '@pyreon/native-compiler': 'native build',
  '@pyreon/native-compiler/audit': 'native build',
  '@pyreon/native-compiler/testing': 'native build',
  '@pyreon/native-compiler/validators': 'runs swiftc and kotlinc on a native build',
  '@pyreon/rich-text/native-plugin': 'native build',
  '@pyreon/runtime-server': 'renders on the server',
  '@pyreon/runtime-server/internal': 'renders on the server',
  '@pyreon/server': 'request handler and prerender',
  '@pyreon/server/internal': 'request handler',
  '@pyreon/storybook/internal': 'Storybook preset',
  '@pyreon/storybook/preset': 'Storybook preset',
  '@pyreon/vite-plugin': 'Vite plugin',
  '@pyreon/vite-plugin/internal': 'Vite plugin',
  '@pyreon/zero-content/internal-server': 'reads content files',
  '@pyreon/zero-content/plugin': 'Vite plugin',
  '@pyreon/zero/ai': 'build plugin and server middleware',
  '@pyreon/zero/api-routes': 'server middleware',
  '@pyreon/zero/cache': 'server middleware',
  '@pyreon/zero/compression': 'server middleware',
  '@pyreon/zero/config': 'read by the Vite config and the server',
  '@pyreon/zero/cors': 'server middleware',
  '@pyreon/zero/edge': 'request handler',
  '@pyreon/zero/favicon': 'Vite plugin',
  '@pyreon/zero/font': 'Vite plugin',
  '@pyreon/zero/font-import-plugin': 'Vite plugin',
  '@pyreon/zero/image-plugin': 'Vite plugin',
  '@pyreon/zero/internal-server': 'test resets of server code',
  '@pyreon/zero/logger': 'server middleware',
  '@pyreon/zero/middleware': 'server middleware',
  '@pyreon/zero/og-image': 'Vite plugin',
  '@pyreon/zero/pipeline': 'request handler',
  '@pyreon/zero/rate-limit': 'server middleware',
  '@pyreon/zero/seo': 'Vite plugin and server middleware',
  '@pyreon/zero/server': 'request handler',
  '@pyreon/zero/testing': 'tests of server middleware',
}

export interface WorkspacePackage {
  name: string
  dir: string
  private: boolean
  exports: Record<string, unknown>
}

/** Every package under `<root>/packages/<group>/<name>`. */
export function workspacePackages(root: string): Map<string, WorkspacePackage> {
  const packages = new Map<string, WorkspacePackage>()
  const base = join(root, 'packages')
  for (const group of readdirSync(base, { withFileTypes: true })) {
    if (!group.isDirectory()) continue
    for (const name of readdirSync(join(base, group.name))) {
      const dir = join(base, group.name, name)
      const file = join(dir, 'package.json')
      if (!existsSync(file)) continue
      const pkg = JSON.parse(readFileSync(file, 'utf8'))
      if (pkg.name) packages.set(pkg.name, { name: pkg.name, dir, private: pkg.private === true, exports: pkg.exports ?? {} })
    }
  }

  return packages
}

/** The file an entry gives a browser: its `browser` condition first, then the source, then the build. */
function browserTarget(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (value === null || typeof value !== 'object') return undefined
  const conditions = value as Record<string, unknown>
  for (const key of ['browser', 'bun', 'import']) {
    const target = browserTarget(conditions[key])
    if (target !== undefined) return target
  }

  return undefined
}

const SOURCE_EXTENSIONS = ['', '.ts', '.tsx', '/index.ts', '/index.tsx']

const sourceFile = (base: string): string | undefined =>
  SOURCE_EXTENSIONS.map((ext) => base + ext).find((file) => /\.[cm]?[jt]sx?$/.test(file) && existsSync(file))

/**
 * The source of `pkg`'s entry `subpath`; `undefined` when the entry is not a
 * module (CSS, JSON, Swift). A `lib/` target is read from the source it is
 * built from, so the check needs no build.
 */
function entrySource(pkg: WorkspacePackage, subpath: string): string | undefined {
  const target = browserTarget(pkg.exports[subpath])
  if (target === undefined || !/\.[cm]?[jt]sx?$/.test(target)) return undefined
  const source = target.replace(/^\.\/lib\//, './src/').replace(/\.[cm]?js$/, '')
  const file = sourceFile(join(pkg.dir, source)) ?? sourceFile(join(pkg.dir, target))
  if (file === undefined) throw new Error(`${pkg.name}${subpath.slice(1)}: no source found for ${target}.`)

  return file
}

/** One run reads a file once, however many entries reach it. */
const importsOfFile = new Map<string, string[]>()

/** The modules `file` loads when it is loaded: its static imports and re-exports that are not types. */
export function staticImports(file: string): string[] {
  const known = importsOfFile.get(file)
  if (known) return known
  const { module } = parseSync(file, readFileSync(file, 'utf8'))
  const imported = module.staticImports
    .filter((statement) => statement.entries.length === 0 || statement.entries.some((entry) => !entry.isType))
    .map((statement) => statement.moduleRequest.value)
  const reexported = module.staticExports
    .flatMap((statement) => statement.entries)
    .flatMap((entry) => (entry.isType || !entry.moduleRequest ? [] : entry.moduleRequest.value))

  const imports = [...new Set([...imported, ...reexported])]
  importsOfFile.set(file, imports)

  return imports
}

/** `node:fs`, and `fs` as well. Bun also calls the npm packages `ws` and `undici` builtins. */
const isNodeModule = (spec: string): boolean => isBuiltin(spec) && spec !== 'ws' && spec !== 'undici'

/** The way from `entry` to the first Node module it reaches, file by file, or `undefined`. */
export function pathToNode(entry: string, packages: ReadonlyMap<string, WorkspacePackage>): string[] | undefined {
  const from = new Map<string, string | undefined>([[entry, undefined]])
  const queue = [entry]
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    for (const spec of staticImports(file)) {
      if (isNodeModule(spec)) {
        const way = [spec]
        for (let at: string | undefined = file; at !== undefined; at = from.get(at)) way.unshift(at)

        return way
      }
      const next = resolveImport(file, spec, packages)
      if (next === undefined || from.has(next)) continue
      from.set(next, file)
      queue.push(next)
    }
  }

  return undefined
}

function resolveImport(
  file: string,
  spec: string,
  packages: ReadonlyMap<string, WorkspacePackage>,
): string | undefined {
  if (spec.startsWith('.')) return sourceFile(resolve(dirname(file), spec.replace(/\.js$/, '')))
  const [, name, subpath] = /^(@[^/]+\/[^/]+|[^@/][^/]*)(\/.*)?$/.exec(spec) ?? []
  const pkg = packages.get(name ?? '')

  return pkg && entrySource(pkg, `.${subpath ?? ''}`)
}

export interface CheckResult {
  /** Entries walked to the end without a Node module. */
  clean: string[]
  /** Entries that reach one and are not in the list, with the way to it. */
  reaches: { entry: string; way: string[] }[]
  /** Entries in the list that reach none, or that do not exist. */
  stale: string[]
}

export function checkEntries(root: string, notForBrowsers: Readonly<Record<string, string>>): CheckResult {
  const packages = workspacePackages(root)
  const result: CheckResult = { clean: [], reaches: [], stale: [] }
  const reaching = new Set<string>()
  for (const pkg of packages.values()) {
    if (pkg.private) continue
    for (const subpath of Object.keys(pkg.exports)) {
      const file = entrySource(pkg, subpath)
      if (file === undefined) continue
      const entry = `${pkg.name}${subpath.slice(1)}`
      const way = pathToNode(file, packages)
      if (way === undefined) result.clean.push(entry)
      else {
        reaching.add(entry)
        if (!(entry in notForBrowsers)) result.reaches.push({ entry, way: way.map((at) => (at.startsWith('/') ? relative(root, at) : at)) })
      }
    }
  }
  result.stale = Object.keys(notForBrowsers).filter((entry) => !reaching.has(entry))

  return result
}

if (import.meta.main) {
  const { clean, reaches, stale } = checkEntries(REPO_ROOT, NOT_FOR_BROWSERS)
  const failed = reaches.length > 0 || stale.length > 0 || clean.length === 0
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ clean, reaches, stale }, null, 2))
    process.exit(failed ? 1 : 0)
  }
  const tag = '[check-client-bundle-node-imports]'
  if (clean.length === 0) console.error(`${tag} FAILED: no entry was walked, so nothing was checked.`)
  for (const { entry, way } of reaches) {
    console.error(`${tag} ${entry} reaches ${way.at(-1)}, which no browser has:`)
    for (const file of way.slice(0, -1)) console.error(`    ${file}`)
  }
  if (reaches.length > 0) {
    console.error(
      '\nImport what the entry needs from a module that does not reach `node:`, or move the server code to an entry of\n' +
        'its own. If only a server, a build or a command line loads the entry, name it in NOT_FOR_BROWSERS.\n',
    )
  }
  for (const entry of stale) {
    console.error(`${tag} ${entry} is in NOT_FOR_BROWSERS but reaches no Node module: take it out of the list.`)
  }
  if (failed) process.exit(1)
  console.log(
    `${tag} OK: ${clean.length} entries of published packages reach no Node module; ` +
      `${Object.keys(NOT_FOR_BROWSERS).length} are not for browsers.`,
  )
}
