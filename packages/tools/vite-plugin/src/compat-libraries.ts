/**
 * One framework per compat app, also when the original one is installed.
 *
 * In an app that was moved over (or that uses a React library) the real `react`
 * is in `node_modules`. In the browser every import goes through the plugin, so
 * nobody meets it. A server is different: Vite leaves packages to Node before it
 * asks any plugin, and Node loads the real React, whose hooks fail inside the
 * layer's renderer ("Cannot read properties of null (reading 'useState')").
 *
 * So the server has to transform the framework's own packages, and every
 * library that imports the framework itself, as it does with `@pyreon/*`.
 */
import { existsSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { _compatAliasTable, type CompatFramework } from './compat-aliases'
import { bareSpecifierPackage, readPackageJson } from './optional-peers'

const REQUIRED = '\0pyreon-compat-required:'

export interface CompatPackages {
  /** What the server transforms: the framework's packages and the libraries on top of it. */
  noExternal: string[]
  /**
   * Every path of the CommonJS libraries among them that a server with these
   * export conditions can load: a dev server has to pre-bundle them.
   */
  commonjs: (conditions: readonly string[]) => string[]
}

type Names = Record<string, string> | undefined

/**
 * Where `name` lives for a file in `from`, by Node's own rule: the real folder,
 * because pnpm and Bun link a package, and what it brought along is next to the
 * real one.
 */
function packageDir(name: string, from: string): string | undefined {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name)
    if (existsSync(join(candidate, 'package.json'))) return realpathSync(candidate)
    if (dirname(dir) === dir) return undefined
  }
}

/** The app's `package.json`: Vite's `root` may be a folder below it, as in `root: 'src'`. */
function appPackage(root: string): ReturnType<typeof readPackageJson> {
  for (let dir = root; ; dir = dirname(dir)) {
    const file = join(dir, 'package.json')
    if (existsSync(file)) return readPackageJson(file)
    if (dirname(dir) === dir) return undefined
  }
}

const hasImport = (exports: unknown): boolean =>
  typeof exports === 'object' &&
  exports !== null &&
  Object.entries(exports).some(([key, value]) => key === 'import' || key === 'module' || hasImport(value))

/**
 * The file that `exports` gives for these conditions, by Vite's rule: one that
 * holds and leads nowhere, `null` too, gives way to the next one. (Node stops
 * at `null`.)
 */
function targetOf(exports: unknown, conditions: ReadonlySet<string>): string | undefined {
  if (typeof exports === 'string') return exports
  if (typeof exports !== 'object' || exports === null) return undefined
  for (const [key, value] of Object.entries(exports)) {
    const target = Array.isArray(exports) || conditions.has(key) ? targetOf(value, conditions) : undefined
    if (target) return target
  }

  return undefined
}

// `existsSync` first: in Bun `statSync` throws for a path below a file.
const isFile = (path: string): boolean => existsSync(path) && statSync(path).isFile()

// Vite refuses a target that is not below the package, such as `index.js`, `.` or `./../x.js`: the server would not start.
const VALID_RE = /^\.\/(?!(?:.*\/)?(?:\.\.?|node_modules)(?:\/|$))./

/** The file that Vite loads for `file`, which may leave out the extension or name a folder. */
const fileAt = (dir: string, file: string): string | undefined =>
  ['', '.mjs', '.js', '/index.js'].map((end) => join(dir, file) + end).find(isFile)

/**
 * What Vite has to pre-bundle of a CommonJS library, one id for each path it
 * exports (`use-sync-external-store/shim`). `way` is Vite's `a > b`: a library
 * that another one brought along may not be found from the app's own folder.
 *
 * An id that leads nowhere stops the dev server, so a path for types, for React
 * Native or for `require` only is left out, as is a stylesheet.
 */
function pathsOf(
  way: string,
  dir: string,
  { exports, main }: { exports?: unknown; main?: unknown },
  conditions: ReadonlySet<string>,
): string[] {
  const isScript = (file: string | undefined): boolean => /\.c?js$/.test(file ?? '')
  if (exports === undefined) {
    const entry = (typeof main === 'string' && main && fileAt(dir, main)) || fileAt(dir, 'index.js')

    return isScript(entry) ? [way] : []
  }
  const paths = Object.entries(exports ?? {}).filter(([key]) => key.startsWith('.'))

  return (paths.length ? paths : [['.', exports] as const]).flatMap(([key, value]) => {
    // Vite refuses the id of a pattern (`./*`) and of a folder (`./lib/`).
    const target = /\*|\/$/.test(key) ? undefined : targetOf(value, conditions)

    // It follows a target to a folder (`./dist`), but not to the package itself.
    return target && VALID_RE.test(target) && isScript(fileAt(dir, target)) ? [way + key.slice(1)] : []
  })
}

/** A package that is linked from a workspace is source, for Vite too: a pre-bundle would not see an edit. */
const isInstalled = (dir: string): boolean => /[\\/]node_modules[\\/]/.test(dir)

export function compatPackages(compat: CompatFramework, root: string): CompatPackages {
  const framework = new Set(Object.keys(_compatAliasTable(compat)).map((id) => bareSpecifierPackage(id)!))
  const libraries = new Set<string>()
  const commonjs: ((conditions: ReadonlySet<string>) => string[])[] = []
  const seen = new Set<string>()
  const visit = (names: Names, from: string, way = ''): void => {
    for (const name of Object.keys(names ?? {})) {
      if (framework.has(name) || name.startsWith('@pyreon/')) continue
      const dir = packageDir(name, from)
      if (!dir || seen.has(dir)) continue
      seen.add(dir)
      const pkg = readPackageJson(join(dir, 'package.json'))
      const dependencies = pkg?.dependencies as Names
      // Only a library that names the framework, and what such a library brings along.
      if (!pkg || !Object.keys({ ...dependencies, ...(pkg.peerDependencies as Names) }).some((n) => framework.has(n))) {
        continue
      }
      libraries.add(name)
      const esm = pkg.type === 'module' || typeof pkg.module === 'string' || hasImport(pkg.exports)
      if (!esm && isInstalled(dir)) commonjs.push((conditions) => pathsOf(way + name, dir, pkg, conditions))
      visit(dependencies, dir, `${way}${name} > `)
    }
  }
  const from = resolve(root)
  const app = appPackage(from)
  visit(app?.dependencies as Names, from)
  visit(app?.devDependencies as Names, from)

  return {
    noExternal: [...framework, ...libraries],
    commonjs: (names) => {
      // Vite has one name for the two modes, and adds the last two itself.
      const mode = process.env.NODE_ENV === 'production' ? 'production' : 'development'
      const conditions = new Set([...names.map((name) => (name === 'development|production' ? mode : name)), 'import', 'default'])

      return commonjs.flatMap((paths) => paths(conditions))
    },
  }
}

/**
 * For the dev server's pre-bundle of a CommonJS library: its `require('react')`
 * becomes an `import`, which the plugin sees and sends to the layer. Vite does
 * this for the browser and leaves it out for Node, where a kept `require` loads
 * the real package.
 */
export function requireToImport(compat: CompatFramework): {
  name: string
  resolveId(id: string, importer: string | undefined, options: { kind?: string }): { id: string; external?: true } | undefined
  load(id: string): string | undefined
} {
  const aliases = _compatAliasTable(compat)

  return {
    name: 'pyreon-compat-require',
    resolveId(id, _importer, { kind }) {
      if (!aliases[id]) return undefined

      return kind === 'require-call' ? { id: REQUIRED + id } : { id, external: true }
    },
    load(id) {
      if (!id.startsWith(REQUIRED)) return undefined

      return `import * as all from ${JSON.stringify(id.slice(REQUIRED.length))}\nmodule.exports = { ...all }\n`
    },
  }
}
