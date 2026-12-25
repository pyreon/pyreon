#!/usr/bin/env bun
/**
 * Published declarations must be consumable, strictly, out of the box.
 *
 * Six checks over every published package's built `lib/`:
 *
 * 1. DECLARED IMPORTS — every package a `.d.ts` imports must be one the package
 *    declares (dependency or peer).
 * 2. STRICT COMPILE — every declared `types` entry compiles with
 *    `skipLibCheck: false` under `strict`.
 * 3. DECLARED MODULES — an entry that only declares modules for the app, such as
 *    `@pyreon/zero/image-types`, does so. A small app references each one by its
 *    package name and imports what it declares; the import must have a type.
 * 4. JSX — for every package with a `./jsx-runtime`, a small app writes elements
 *    and components: the right ones compile, the wrong ones are errors.
 * 5. EXAMPLES — for the packages around a library, the first example of the README
 *    compiles in an app.
 * 6. ONE COPY — a class with a private member is declared once in a package, and an
 *    entry has its types in the folder of the others.
 *
 * Both failures are invisible to a normal consumer, which is the point. The
 * `@pyreon/typescript` preset (like most) sets `skipLibCheck: true`, and under it
 * an unresolvable import or an invalid declaration is not reported — the type
 * just becomes `any`. Found this way: `s.string().iso.date()` returned `any`
 * (polymorphic `this` emitted inside an object type literal, TS2526), and every
 * `@pyreon/elements` props type violated `ComponentFn`'s bound once emitted.
 *
 * Check 2 also finds a name that points at itself. The build merges source files,
 * so `namespace JSX { type HTMLAttributes<T> = Props.HTMLAttributes<T> }` came out
 * of it as `type HTMLAttributes<T> = HTMLAttributes<T>`, though the source was fine.
 *
 * Check 1 in detail:
 *
 * The declaration emitter writes whatever module a type came from, and an
 * inferred type often comes from a DEPENDENCY'S dependency: `@pyreon/feature`'s
 * `featureTableFeatures` was emitted as `import("@tanstack/table-core")…`, a
 * package only `@pyreon/table` declares. Inside this workspace it resolved, so
 * every local check was green. In a consumer's install it does not — pnpm and
 * bun's isolated layout never expose a transitive dependency — and TypeScript
 * does not report an unresolvable import in a `.d.ts` under the default
 * `skipLibCheck: true` (which `@pyreon/typescript` ships). The type silently
 * becomes `any`. A consumer loses strict typing and nothing says so.
 *
 * The fix is always one of: declare the package, or annotate the export with a
 * type the package re-exports. This gate finds the cases.
 *
 * Check 3 in detail: `declare module '*.jpg?optimize' { … }` declares a module
 * only in a file without an import or export of its own. The build ends every
 * declaration that it writes with `export {}`, so 0.59.0 shipped `image-types`
 * and `font-types` without effect, and check 2 is content with such a file. The
 * fix is a hand-written `.d.ts` that `exports` names directly as a string.
 *
 * Check 4 in detail: TypeScript looks at `ElementType` and `LibraryManagedAttributes`
 * in the namespace `JSX` without following an export. The build turns a module that is
 * exported as the namespace into `declare namespace x { export { ElementType, … } }`.
 * With that TypeScript 6 crashes on the first element of an app ("Cannot read
 * properties of undefined"), and every version ignores the defaults of a class. The
 * declaration itself is valid, so check 2 is content with it, and so are the tests
 * of the package, which read the source.
 *
 * Check 5 in detail: some libraries add names to a type of another package, as
 * TipTap's StarterKit adds `toggleBold()` to its editor. An app has them only when a
 * built declaration imports the package that adds them, and the build drops an import
 * that no export uses. In this repository the source is read, so only an app shows it.
 *
 * Check 6 in detail: TypeScript compares a class with a private member by its declaration
 * and not by its shape. `@pyreon/validate/json-schema` had its types in `lib/` and the other
 * entries in `lib/types/`; the build wrote it on its own, with a second class `Schema`, so
 * `toJsonSchema(s.string())` was an error in every app ("separate declarations of a private
 * property"). Each declaration alone is valid, and in this repository the source is read.
 *
 * Reads built `lib/` — run after `bun scripts/bootstrap.ts`.
 */
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { builtinModules } from 'node:module'
import { dirname, join, matchesGlob, relative } from 'node:path'
import { stripSrcFromFiles } from './strip-bun-condition'

const BUILTINS = new Set(builtinModules)

/** Remove comments so prose like `…from 'no config'` is not read as an import. */
export function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

/** Package name of a bare specifier, or null for relative / builtin ones. */
export function packageOf(spec: string): string | null {
  if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('node:')) return null
  const name = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]!
  return BUILTINS.has(name) ? null : name
}

/** Every package a declaration file imports: `import … from`, `export … from`, `import("…")`, `import "…"`. */
export function declarationImports(src: string): Set<string> {
  const out = new Set<string>()
  const code = stripComments(src)
  const patterns = [
    /^\s*(?:import|export)\b[^'"\n;]*?\bfrom\s*["']([^"']+)["']/gm,
    /\bimport\(\s*["']([^"']+)["']\s*\)/g,
    /^\s*import\s+["']([^"']+)["']/gm,
  ]
  for (const re of patterns) {
    for (const m of code.matchAll(re)) {
      const name = packageOf(m[1]!)
      if (name) out.add(name)
    }
  }

  return out
}

interface Manifest {
  name: string
  private?: boolean
  types?: string
  exports?: Record<string, unknown> | string
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  files?: string[]
}

/** The files below one `exports` value: the value itself, or those of its conditions. */
function filesIn(node: unknown): string[] {
  if (typeof node === 'string') return [node]
  if (!node || typeof node !== 'object') return []

  return Object.values(node).flatMap(filesIn)
}

const isDeclaration = (file: string): boolean => /\.d\.[cm]?ts$/.test(file)

/** The declaration files below one `exports` value. */
const declarationsIn = (node: unknown): string[] => filesIn(node).filter(isDeclaration)

/** Every declaration file a package's manifest names as an entry. */
export function typesEntries(pkg: Manifest): string[] {
  return [...new Set([...declarationsIn(pkg.types), ...declarationsIn(pkg.exports)])].sort()
}

/**
 * The modules a declaration file declares for the whole app, or null when the
 * file holds anything else (an augmentation next to imports is not one of these).
 * An `export {}` does not count as something else: it is what breaks such a file.
 */
export function ambientModules(src: string): string[] | null {
  return onlyBlocks(src, /declare\s+module\s+(['"])(?<name>.+?)\1\s*(?<open>\{|;|$)/gm)
}

/** Whether a declaration file only extends the global scope. */
function onlyDeclaresGlobals(src: string): boolean {
  return onlyBlocks(src, /declare\s+(?<name>global)\s*(?<open>\{)/g) !== null
}

/** The names of the blocks that `pattern` finds, or null when the file has none or holds anything else. */
function onlyBlocks(src: string, pattern: RegExp): string[] | null {
  const code = stripComments(src)
  const names: string[] = []
  let rest = ''
  let at = 0
  for (const m of code.matchAll(pattern)) {
    if (m.index < at) continue
    rest += code.slice(at, m.index)
    names.push(m.groups!.name!)
    at = m.index + m[0].length
    if (m.groups!.open === '{') at = endOfBlock(code, at)
  }
  rest += code.slice(at)
  const empty = rest.replace(/export\s*\{\s*\}\s*;?/g, '').trim() === ''

  return empty && names.length > 0 ? names : null
}

/** The position after the `}` that closes the block whose content starts at `from`. */
function endOfBlock(code: string, from: number): number {
  let depth = 1
  let i = from
  for (; i < code.length && depth > 0; i++) {
    if (code[i] === '{') depth++
    else if (code[i] === '}') depth--
  }

  return i
}

/** An app that references `entry` and imports every module it declares. */
export function ambientConsumer(entry: string, modules: readonly string[]): string {
  const uses = modules.map((name, i) => {
    const specifier = name.replaceAll('*', './file')
    // The key is what the error of `tsc` prints.
    const untyped = `{ ${JSON.stringify(`the module ${name} has the type any`)}: true }`

    return [
      `import * as module${i} from '${specifier}'`,
      `export const typed${i}: [Untyped<typeof module${i}>] extends [never] ? 'typed' : ${untyped} = 'typed'`,
    ].join('\n')
  })

  return [
    `/// <reference types="${entry}" />`,
    '/** The members of a module that are `any`. */',
    'type Untyped<T> = { [K in keyof T]-?: 0 extends 1 & T[K] ? K : never }[keyof T]',
    ...uses,
    '',
  ].join('\n')
}

/** An entry that only declares modules, by the name an app references it with. */
interface AmbientEntry {
  name: string
  modules: string[]
}

/**
 * The entries of all packages that only declare modules. A file with nothing but
 * a reference to such an entry counts as one too: it promises the same modules.
 */
export function ambientEntries(packages: readonly { dir: string; pkg: Manifest }[]): AmbientEntry[] {
  const sources = new Map<string, string>()
  for (const { dir, pkg } of packages) {
    if (!pkg.exports || typeof pkg.exports !== 'object') continue
    for (const [key, value] of Object.entries(pkg.exports)) {
      for (const file of declarationsIn(value)) {
        if (existsSync(join(dir, file))) sources.set(join(pkg.name, key), readFileSync(join(dir, file), 'utf8'))
      }
    }
  }
  const modulesOf = (name: string, seen: readonly string[] = []): string[] | null => {
    const src = sources.get(name)
    if (src === undefined || seen.includes(name)) return null
    const target = /^\/\/\/ <reference types="([^"]+)" \/>$/m.exec(src)?.[1]
    if (target && stripComments(src).trim() === '') return modulesOf(target, [...seen, name])

    return ambientModules(src)
  }

  return [...sources.keys()].flatMap((name) => {
    const modules = modulesOf(name)
    return modules ? [{ name, modules }] : []
  })
}

/**
 * Entries without code, `"./x": "./types/x.d.ts"` or `"./x": { "types": … }`, that
 * declare nothing for an app. With no code behind it, such a file has to hold
 * `declare module` blocks (or `declare global`) and nothing else: one import at the
 * top turns the blocks into augmentations of modules that do not exist.
 */
export function entriesWithoutModules(
  packages: readonly { dir: string; pkg: Manifest }[],
  ambient: readonly AmbientEntry[],
): string[] {
  const known = new Set(ambient.map(({ name }) => name))

  return packages.flatMap(({ dir, pkg }) =>
    Object.entries(typeof pkg.exports === 'object' ? pkg.exports : {}).flatMap(([key, value]) => {
      const name = join(pkg.name, key)
      const files = filesIn(value)
      if (known.has(name) || !files.every(isDeclaration)) return []

      return files
        .filter((file) => existsSync(join(dir, file)) && !onlyDeclaresGlobals(readFileSync(join(dir, file), 'utf8')))
        .map((file) => `  ${name}\n    ${file} holds more than \`declare module\` blocks, for example an import or an export.\n`)
    }),
  )
}

/** Entry files that a manifest names and that do not exist. */
export function missingEntries(dir: string, pkg: Manifest): string[] {
  return typesEntries(pkg).filter((entry) => !existsSync(join(dir, entry)))
}

/**
 * Entry files that npm would leave out, by the `files` list the publish step
 * writes. As in npm, the last pattern that matches a file decides, and `!types`
 * without a slash means a folder with that name at any depth.
 */
export function unpublishedEntries(pkg: Manifest): string[] {
  const files = stripSrcFromFiles(pkg.files)
  if (!Array.isArray(files)) return []
  const rules = files.map((entry: string) => {
    const pattern = entry.replace(/^!?(\.?\/)?|\/$/g, '')
    const keeps = !entry.startsWith('!')

    return { keeps, glob: keeps || pattern.includes('/') ? pattern : `**/${pattern}` }
  })

  return typesEntries(pkg).filter((entry) => {
    const path = entry.replace(/^\.\//, '')

    return !rules.findLast(({ glob }) => matchesGlob(path, glob) || matchesGlob(path, `${glob}/**`))?.keeps
  })
}

/** Imported packages that are neither the package itself nor a dependency / peer. */
export function undeclaredImports(pkg: Manifest, imported: Iterable<string>): string[] {
  const declared = new Set([
    pkg.name,
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.peerDependencies ?? {}),
  ])

  return [...imported].filter((n) => !declared.has(n)).sort()
}

function declarationFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return declarationFiles(p)
    return /\.d\.[cm]?ts$/.test(p) ? [p] : []
  })
}

/** Every published package under `packages/`, with its folder. */
function publishedPackages(root: string): { dir: string; pkg: Manifest }[] {
  const base = join(root, 'packages')
  const categories = readdirSync(base).filter((name) => statSync(join(base, name)).isDirectory())

  return categories
    .flatMap((category) => readdirSync(join(base, category)).map((name) => join(base, category, name)))
    .filter((dir) => existsSync(join(dir, 'package.json')))
    .map((dir) => ({ dir, pkg: JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest }))
    .filter(({ pkg }) => !pkg.private)
}

/** Entries outside of `lib/types/` in a package that has its types there: the build writes them on their own, with copies of what they share. */
export function strayEntries(pkg: Manifest): string[] {
  const built = typesEntries(pkg).filter((entry) => entry.startsWith('./lib/'))
  const inTypes = (entry: string): boolean => entry.startsWith('./lib/types/')

  return built.some(inTypes) ? built.filter((entry) => !inTypes(entry)) : []
}

/** Classes with a private or protected member that more than one of the `files` declares, with those files. */
export function repeatedClasses(files: readonly { file: string; source: string }[]): { name: string; files: string[] }[] {
  const found = new Map<string, string[]>()
  for (const { file, source } of files) {
    for (const [, name, body] of source.matchAll(/^(?:export )?(?:default )?(?:declare )?(?:abstract )?class (\w+)[^\n]*\{\n([\s\S]*?)^\}/gm)) {
      if (/^\s+(?:private |protected |#private)/m.test(body!)) found.set(name!, [...(found.get(name!) ?? []), file])
    }
  }

  return [...found].filter(([, where]) => where.length > 1).map(([name, where]) => ({ name, files: where }))
}

/** What is wrong with the manifest of one package, for the declarations it ships. */
function manifestFindings(root: string, dir: string, pkg: Manifest, files: readonly string[]): string[] {
  const firstSeen = new Map<string, string>()
  for (const f of files) {
    for (const n of declarationImports(readFileSync(f, 'utf8'))) {
      if (!firstSeen.has(n)) firstSeen.set(n, relative(root, f))
    }
  }

  return [
    ...missingEntries(dir, pkg).map((e) => `  ${pkg.name}: the entry ${e} does not exist`),
    ...unpublishedEntries(pkg).map((e) => `  ${pkg.name}: the entry ${e} is not in "files", so npm leaves it out`),
    ...undeclaredImports(pkg, firstSeen.keys()).map(
      (n) => `  ${pkg.name}: imports "${n}" (${firstSeen.get(n)}) but does not declare it`,
    ),
    ...strayEntries(pkg).map((e) => `  ${pkg.name}: the entry ${e} is not in ./lib/types/ like the others, so it has its own copy of their classes`),
    ...repeatedClasses(files.map((f) => ({ file: relative(dir, f), source: readFileSync(f, 'utf8') }))).map(
      (c) => `  ${pkg.name}: the class ${c.name} has private members and is declared in ${c.files.join(' and ')}: to TypeScript these are two types`,
    ),
  ]
}

function main(): void {
  // Real path: on macOS `/tmp` is a symlink, and a declaration reached under two
  // spellings is loaded twice (core's global JSX types then collide).
  const root = realpathSync(new URL('..', import.meta.url).pathname)
  const published = publishedPackages(root)
  const built = published.filter(({ dir }) => existsSync(join(dir, 'lib')))
  const missingLib = published.length - built.length
  const findings: string[] = []
  const entries: string[] = []
  const packages: { dir: string; pkg: Manifest }[] = []
  for (const { dir, pkg } of built) {
    const own = typesEntries(pkg)
      .map((e) => join(dir, e))
      .filter((f) => existsSync(f))
    const files = [...new Set([...declarationFiles(join(dir, 'lib')), ...own])]
    if (files.length === 0) continue
    packages.push({ dir, pkg })
    entries.push(...own)
    findings.push(...manifestFindings(root, dir, pkg, files))
  }
  const scanned = packages.length

  if (scanned === 0) {
    console.error('[check-declarations] ✗ no built declarations found — run `bun scripts/bootstrap.ts` first.')
    process.exit(1)
  }
  if (missingLib > 0) {
    console.warn(`[check-declarations] ${missingLib} published package(s) have no lib/ — not checked.`)
  }
  if (findings.length > 0) {
    console.error(`[check-declarations] ✗ ${findings.length} problem(s) in published declarations:`)
    for (const f of findings) console.error(f)
    console.error(
      '\nA consumer cannot resolve these, and under the default skipLibCheck the type silently becomes `any`.\n' +
        'Fix an undeclared package: add it to dependencies (or peerDependencies), or annotate the export with\n' +
        'a type a declared dependency re-exports. Fix an entry: write the file, and add its folder to "files".\n' +
        'Fix a class with two declarations: let all entries of the package have their types in ./lib/types/.',
    )
    process.exit(1)
  }
  console.log(`[check-declarations] ✓ ${scanned} package(s): every declaration import is declared, every class with private members once.`)

  const strict = strictCompile(root, entries)
  if (!strict.ok) {
    console.error(`[check-declarations] ✗ published declarations do not compile with skipLibCheck: false:\n`)
    console.error(strict.output)
    console.error('Under the default skipLibCheck these errors are silent and the affected type becomes `any`.')
    console.error(strictFix(strict.output))
    process.exit(1)
  }
  console.log(`[check-declarations] ✓ ${entries.length} entry declaration(s) compile strictly.`)

  const ambient = ambientEntries(packages)
  const problems = [...entriesWithoutModules(packages, ambient), ...ambientProblems(root, packages, ambient)]
  if (problems.length > 0) {
    console.error('[check-declarations] ✗ an entry that declares modules does not give an app their types:\n')
    for (const p of problems) console.error(p)
    console.error(
      'Fix: write the declaration by hand as `types/<name>.d.ts`, without an import or export of its own,\n' +
        'and let `exports` name that file directly: `"./<name>": "./types/<name>.d.ts"`.',
    )
    process.exit(1)
  }
  console.log(`[check-declarations] ✓ ${ambient.length} entry(s) that declare modules give an app their types.`)

  const runtimes = jsxRuntimes(packages)
  const jsx = jsxProblems(root, packages, runtimes)
  if (jsx.length > 0) {
    console.error('[check-declarations] ✗ JSX does not have its types in an app:\n')
    for (const p of jsx) console.error(p)
    console.error(
      'Fix: declare `ElementType` and `LibraryManagedAttributes` in the namespace itself. As names that the\n' +
        `namespace only exports, TypeScript crashes on the first and ignores the second. ${NAMESPACE_FIX}`,
    )
    process.exit(1)
  }
  console.log(`[check-declarations] ✓ ${runtimes.length} JSX runtime(s) give an app the types of its elements.`)

  const examples = exampleProblems(root, packages)
  if (examples.length > 0) {
    console.error('[check-declarations] ✗ the first example of a README does not compile in an app, or was not checked:\n')
    for (const p of examples) console.error(p)
    console.error('Fix the example. When a name of the library is missing, export a type of the package that adds it. Build a missing lib/ with `bun scripts/bootstrap.ts`.')
    process.exit(1)
  }
  console.log(`[check-declarations] ✓ the first example compiles in the README of ${WITH_LIBRARY.length} package(s) around a library.`)
}

/** How to write a namespace whose names the package exports as well. */
const NAMESPACE_FIX =
  'Write a `declare namespace`,\nwhich can hold both: `type ElementType = …`, and `export type { HTMLAttributes }` for a name from outside.'

/** Compile one small app for each entry, with the packages installed by name. */
export function ambientProblems(
  root: string,
  packages: readonly { dir: string; pkg: Manifest }[],
  ambient: readonly AmbientEntry[],
): string[] {
  // One program for each entry: in a shared one, an entry without effect would
  // hide behind another that declares the same modules.
  const apps = ambient.map(({ name, modules }) => ({ name, file: 'app.ts', source: ambientConsumer(name, modules) }))

  return appProblems(root, packages, apps, (lines) => {
    // A module that is not found is `any` as well: its first error says it all.
    const notFound = lines.filter((line) => line.includes('error TS2307'))

    return notFound.length > 0 ? notFound : lines
  })
}

/** The packages that JSX can be compiled for. */
export function jsxRuntimes(packages: readonly { pkg: Manifest }[]): string[] {
  return packages.flatMap(({ pkg }) =>
    typeof pkg.exports === 'object' && declarationsIn(pkg.exports['./jsx-runtime']).length > 0 ? [pkg.name] : [],
  )
}

/** The layers with class components, whose `defaultProps` make a prop optional in JSX. */
const WITH_CLASSES = new Set(['@pyreon/react-compat', '@pyreon/preact-compat'])

/** An app that writes elements and components in the JSX of `runtime`. `@ts-expect-error` marks what must not compile. */
export function jsxConsumer(runtime: string, classes = WITH_CLASSES.has(runtime)): string {
  const lines = [
    `/** @jsxImportSource ${runtime} */`,
    ...(classes ? [`import { Component } from '${runtime}'`] : []),
    'const Card = (props: { title: string }) => <b>{props.title}</b>',
    'export const right = <div id="a"><Card title="b" /></div>',
    '// @ts-expect-error -- a prop is missing',
    'export const missing = <Card />',
    '// @ts-expect-error -- an element without such an attribute',
    'export const unknown = <div titel="a" />',
  ]
  if (classes) {
    lines.push(
      'class Box extends Component<{ title: string; size: number }> {',
      '  static defaultProps = { size: 1 }',
      '  render() { return <b>{this.props.title}</b> }',
      '}',
      'export const withDefault = <Box title="a" />',
      '// @ts-expect-error -- a prop without a default is missing',
      'export const withoutDefault = <Box size={2} />',
    )
  }

  return `${lines.join('\n')}\n`
}

/** Compile a small app in the JSX of each runtime, with the packages installed by name. */
export function jsxProblems(
  root: string,
  packages: readonly { dir: string; pkg: Manifest }[],
  runtimes: readonly string[],
): string[] {
  const apps = runtimes.map((name) => ({ name, file: 'app.tsx', source: jsxConsumer(name) }))

  return appProblems(root, packages, apps, (lines) => {
    // When TypeScript itself crashes, it prints its own source and a stack.
    const crash = lines.find((line) => /^\w*Error: /.test(line))

    return crash === undefined ? lines : [`TypeScript crashes: ${crash}`]
  })
}

/** The packages whose users see the types of a library through ours. */
const WITH_LIBRARY = ['charts', 'code', 'dnd', 'document', 'flow', 'rich-text', 'table', 'virtual'].map((name) => `@pyreon/${name}`)

/** The first example of a README, in TypeScript. */
export const firstExample = (readme: string): string | undefined => /^```tsx?[^\n]*\n([\s\S]*?)^```/m.exec(readme)?.[1]

/** Compile the first example in the README of each package in `names`, with the packages installed by name. A name that is not among them is a problem too. */
export function exampleProblems(root: string, packages: readonly { dir: string; pkg: Manifest }[], names: readonly string[] = WITH_LIBRARY): string[] {
  const examples = packages
    .filter(({ pkg }) => names.includes(pkg.name))
    .map(({ dir, pkg }) => ({ name: pkg.name, source: firstExample(readFileSync(join(dir, 'README.md'), 'utf8')) }))
  const apps = examples.flatMap(({ name, source }) => (source === undefined ? [] : [{ name, file: 'app.tsx', source: `${source}\nexport {}\n` }]))
  const without = examples.filter(({ source }) => source === undefined).map(({ name }) => `  ${name}\n    has no example in its README.\n`)
  const absent = names
    .filter((name) => !examples.some((example) => example.name === name))
    .map((name) => `  ${name}\n    was not checked: it has no built lib/, or no package has this name (see WITH_LIBRARY).\n`)

  return [...absent, ...without, ...appProblems(root, packages, apps, (lines) => lines)]
}

/** Compile one app for each entry of `apps`, with the packages installed by name. `explain` picks the lines to show. */
function appProblems(
  root: string,
  packages: readonly { dir: string; pkg: Manifest }[],
  apps: readonly { name: string; file: string; source: string }[],
  explain: (lines: string[]) => string[],
): string[] {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-check-app-')))
  try {
    for (const { dir: target, pkg } of packages) {
      const link = join(dir, 'node_modules', pkg.name)
      mkdirSync(dirname(link), { recursive: true })
      symlinkSync(target, link)
    }

    return apps.flatMap(({ name, file, source }, i) => {
      const app = join(dir, `app${i}`)
      mkdirSync(app)
      writeFileSync(join(app, file), source)
      const { ok, output } = compile(root, app, { files: [file], skipLibCheck: true, cwd: app })
      if (ok) return []

      return [[`  ${name}`, ...explain(output.trimEnd().split('\n')).map((line) => `    ${line}`), ''].join('\n')]
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** How to fix what the strict compile found. */
export function strictFix(output: string): string {
  const fix = 'Fix the SOURCE so the emitted declaration is valid (usually: give an inferred export a named type).'
  // TS2456: "Type alias 'X' circularly references itself."
  const name = /error TS2456: Type alias '([^']+)'/.exec(output)?.[1]
  if (name === undefined) return fix

  return (
    `${fix}\n\`${name}\` points at itself, probably only in the built file: the build merges files, and inside a\n` +
    `\`namespace\` the name hides the type of the same name outside. ${NAMESPACE_FIX}`
  )
}

/** Compile the given declaration entries the way a strict consumer would. */
export function strictCompile(root: string, entries: string[]): { ok: boolean; output: string } {
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-check-declarations-'))
  try {
    return compile(root, dir, { files: entries, skipLibCheck: false })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Run `tsc` in `dir` with the settings of a strict app. */
function compile(
  root: string,
  dir: string,
  { files, skipLibCheck, cwd = root }: { files: string[]; skipLibCheck: boolean; cwd?: string },
): { ok: boolean; output: string } {
  const config = join(dir, 'tsconfig.json')
  writeFileSync(
    config,
    JSON.stringify({
      compilerOptions: {
        strict: true,
        noEmit: true,
        skipLibCheck,
        module: 'ESNext',
        moduleResolution: 'bundler',
        target: 'ES2022',
        lib: ['ES2022', 'DOM', 'DOM.Iterable'],
        jsx: 'preserve',
        jsxImportSource: '@pyreon/core',
        types: [],
      },
      files,
    }),
  )
  const tsc = join(root, 'node_modules', '.bin', 'tsc')
  const r = spawnSync(tsc, ['-p', config], { cwd, encoding: 'utf8' })

  return { ok: r.status === 0, output: `${r.stdout ?? ''}${r.stderr ?? ''}`.replaceAll(`${root}/`, '') }
}

if (import.meta.main) main()
