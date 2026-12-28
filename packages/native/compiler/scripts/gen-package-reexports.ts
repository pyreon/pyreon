/**
 * Generate `src/package-reexports.ts`: the exports that one Pyreon package passes on from another one.
 *
 * `signal` is a name of `@pyreon/store` too, and it is the same function as the one of `@pyreon/reactivity`. The native
 * compiler lowers an export by the package that declares it, so it needs to know this for every entry of every package,
 * through any number of steps and renames. TypeScript answers it from the sources.
 *
 * Run: `bun packages/native/compiler/scripts/gen-package-reexports.ts`. With `--check`, a gate of `validate-fast`, it
 * writes nothing and fails when the committed file says something else than the packages.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import ts from 'typescript'

const REPO = resolve(import.meta.dirname, '../../../..')
const OUT = join(import.meta.dirname, '../src/package-reexports.ts')

interface Entry {
  readonly package: string
  /** What an app imports from: the package's name, or one of its subpaths. */
  readonly module: string
  readonly file: string
}

interface Exported {
  readonly entry: Entry
  readonly name: string
  readonly symbol: ts.Symbol
}

type Manifest = { name: string; private?: boolean; exports?: Record<string, string | { bun?: string }> }

/** The packages an app can install, each with its folder. */
function publishedPackages(repo: string): { folder: string; manifest: Manifest }[] {
  const root = join(repo, 'packages')

  return readdirSync(root)
    .flatMap((group) => readdirSync(join(root, group)).map((name) => join(root, group, name)))
    .filter((folder) => existsSync(join(folder, 'package.json')))
    .map((folder) => ({ folder, manifest: JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as Manifest }))
    .filter(({ manifest }) => manifest.private !== true)
}

/** Every entry with a source that an app's code imports from. A compiler plugin is not one. */
function entriesOf({ folder, manifest }: { folder: string; manifest: Manifest }): Entry[] {
  return Object.entries(manifest.exports ?? {}).flatMap(([path, target]) => {
    const source = typeof target === 'string' ? undefined : target.bun
    if (source === undefined || !/\.tsx?$/.test(source) || path.endsWith('/native-plugin')) return []

    return [{ package: manifest.name, module: manifest.name + path.slice(1), file: join(folder, source) }]
  })
}

const OPTIONS: ts.CompilerOptions = {
  noEmit: true,
  noLib: true,
  types: [],
  skipLibCheck: true,
  module: ts.ModuleKind.ESNext,
  target: ts.ScriptTarget.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  customConditions: ['bun'],
  jsx: ts.JsxEmit.Preserve,
  allowImportingTsExtensions: true,
}

/** The entry that stands for its package: the main one first. */
const byRank = (name: string) => (a: Exported, b: Exported): number =>
  Number(a.name !== name) - Number(b.name !== name) || a.entry.module.length - b.entry.module.length || (a.entry.module < b.entry.module ? -1 : 1)

/** `module` → the module that declares the export → the names, `name=other` where that module calls it otherwise. */
export type Reexports = Record<string, Record<string, string[]>>

/** Read the re-exports from the sources of the repository. */
export function readReexports(repo: string = REPO): Reexports {
  const packages = publishedPackages(repo)
  const entries = packages.flatMap(entriesOf)
  const program = ts.createProgram(entries.map((e) => e.file), OPTIONS)
  const checker = program.getTypeChecker()
  const packageOf = (symbol: ts.Symbol): string | undefined => {
    const file = symbol.declarations?.[0]?.getSourceFile().fileName

    return file === undefined ? undefined : packages.find(({ folder }) => file.startsWith(`${folder}/`))?.manifest.name
  }
  const exported = entries.flatMap((entry): Exported[] => {
    const module = checker.getSymbolAtLocation(program.getSourceFile(entry.file)!)

    return (module === undefined ? [] : checker.getExportsOfModule(module)).map((s) => ({
      entry,
      name: s.name,
      symbol: s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s,
    }))
  })
  const homes = new Map<ts.Symbol, Exported[]>()
  for (const e of exported) if (packageOf(e.symbol) === e.entry.package) homes.set(e.symbol, [...(homes.get(e.symbol) ?? []), e])
  const out: Reexports = {}
  for (const { entry, name, symbol } of exported) {
    if (packageOf(symbol) === entry.package) continue
    // Declared in a package outside of this repository, or not exported by the one that declares it: it stays the passing one's.
    const [home] = [...(homes.get(symbol) ?? [])].sort(byRank(name))
    if (home === undefined) continue
    const names = ((out[entry.module] ??= {})[home.entry.module] ??= [])
    names.push(home.name === name ? name : `${name}=${home.name}`)
  }

  return out
}

/** The source of `src/package-reexports.ts`. */
export function reexportsSource(reexports: Reexports): string {
  const modules = Object.keys(reexports).sort()
  const lines = modules.flatMap((module) => [
    `  '${module}': {`,
    ...Object.keys(reexports[module]!)
      .sort()
      .map((home) => `    '${home}': '${[...reexports[module]![home]!].sort().join(' ')}',`),
    '  },',
  ])

  return `// Generated by \`bun packages/native/compiler/scripts/gen-package-reexports.ts\` from what the packages export. Do not edit.

/** Module → the module that declares the exports it passes on → their names, \`name=other\` where that one calls it \`other\`. */
export const PACKAGE_REEXPORTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
${lines.join('\n')}
}
`
}

/** Write the file, or only compare it. The exit code. */
function main(isCheck: boolean): number {
  const source = reexportsSource(readReexports())
  const file = relative(REPO, OUT)
  const isCurrent = existsSync(OUT) && readFileSync(OUT, 'utf8') === source
  if (isCheck && !isCurrent) {
    console.error(`✗ ${file} is not what the packages export. Run: bun packages/native/compiler/scripts/gen-package-reexports.ts`)
    return 1
  }
  if (!isCurrent) writeFileSync(OUT, source)
  console.log(`✓ ${file} is what the packages export`)

  return 0
}

if (import.meta.main) process.exit(main(process.argv.includes('--check')))
