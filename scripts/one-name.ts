#!/usr/bin/env bun
/**
 * Give every concept its one name in this repository: sources, tests, examples, templates and documentation.
 *
 *   bun scripts/one-name.ts                       # what would change
 *   bun scripts/one-name.ts --write               # change it
 *   bun scripts/one-name.ts --report=<file.json>  # also write down what changed and what is left
 *   bun scripts/one-name.ts --only=packages/core  # look at one part of the tree (never with --write: the
 *                                                 # users of a name are found through its old declaration)
 *
 * `packages/tools/cli/src/codemods/one-name/names.ts` is the list and its engine does the work, as in an app; here it reads
 * the source types, renames the declarations too and follows an object into the private types it is handed to. A second run
 * changes nothing.
 *
 * It is for the rename itself: on code that has the new names it still lists places where one word is both an old name and
 * a new one (`auth.status`), because the source types cannot tell them apart. `pyreon upgrade` reads the installed version.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join, relative } from 'node:path'
import ts from 'typescript'
import { renameCss } from '../packages/tools/cli/src/codemods/one-name'
import { type Edit, edited } from '../packages/tools/cli/src/codemods/one-name/edits'
import { renameNames } from '../packages/tools/cli/src/codemods/one-name/engine'
import { NAME_CHANGES, type NameChange } from '../packages/tools/cli/src/codemods/one-name/names'
import type { Place } from '../packages/tools/cli/src/codemods/one-name/places'
import { packageAt, renameText } from './one-name-text'

const ROOT = join(import.meta.dir, '..')
const SOURCE = /\.[mc]?[jt]sx?$/
/** Holds the old names on purpose: the list, its tests, history, and files other scripts write. */
const KEEP = /(?:^|\/)(?:CHANGELOG\.md|bun\.lock|llms(?:-full)?\.txt)$|^\.changeset\/|\/lib\/|codemods\/one-name|codemod-one-name|one-name-project|upgrade-codemods\.test|^scripts\/(?:check-)?one-name|\/api-reference\.ts$|^docs\/src\/content\/docs\/reference\/|^docs\/src\/content\/blog\/|^docs\/src\/content\/docs\/upgrad/

/** Lines of other files that name an old name, or a wrong argument, on purpose: a message, its test, another API. */
const ON_PURPOSE: Readonly<Record<string, RegExp>> = {
  'docs/src/content/docs/zero.md': /`keyFn` is `key`/,
  // Tests of the message for a value given where the options go.
  'packages/fundamentals/auth/src/tests/input-checks.test.ts': /\(o\) => |3600 as never/,
  // The native name of `pending`.
  'packages/fundamentals/hooks/src/native-plugin/web-accessors.ts': /`auth\.isSigningIn`/,
  'packages/fundamentals/storage/src/tests/option-names.test.ts': /stops for `serializer`/,
  // The text of the HTTP header goes in as `retryAfter`; only the result is in milliseconds.
  'packages/fundamentals/upload/src/manifest.ts': /'errorFromStatus'/,
  'packages/fundamentals/upload/src/tests/resume.test.ts': /under the name `maxAge`/,
  'packages/fundamentals/upload/src/tests/test-server.ts': /&retryAfter=/,
  'packages/zero/zero/src/tests/rate-limit.test.ts': /for a `keyFn`/,
}

/** Files with an untyped value (a dynamic import, `any`) whose package is known. */
const ABOUT: Readonly<Record<string, string>> = {
  'packages/zero/zero/src/tests/data-path-server-view.test.ts': '@pyreon/router',
}

/** What no app can name: types that hold a renamed option after an untyped step (`.config(opts)` of kinetic is a record inside), and a function inside a package. */
const INSIDE: readonly NameChange[] = [
  {
    op: 'member',
    pkg: '@pyreon/kinetic',
    owners: ['KineticConfig', 'TransitionProps', 'TransitionGroupProps', 'StaggerProps', 'CollapseProps', 'TransitionItemProps', 'TransitionRendererProps', 'CollapseRendererProps', 'GroupRendererProps', 'StaggerRendererProps'],
    from: 'timeout',
    to: 'timeoutMs',
  },
  { op: 'member', pkg: '@pyreon/kinetic', owners: ['KineticConfig', 'StaggerProps', 'StaggerRendererProps'], from: 'interval', to: 'intervalMs' },
  // Exported for the tests of the package only.
  { op: 'args', pkg: '@pyreon/auth', fn: 'fetchJwks', at: 1, names: ['fetch'], into: 2 },
]

interface Workspace {
  dir: string
  entries: Map<string, string>
}

/** Every `@pyreon/*` package of the tree with its source entries. */
function workspaces(): Map<string, Workspace> {
  const out = new Map<string, Workspace>()
  for (const category of readdirSync(join(ROOT, 'packages'), { withFileTypes: true })) {
    if (!category.isDirectory()) continue
    for (const name of readdirSync(join(ROOT, 'packages', category.name))) {
      const dir = join(ROOT, 'packages', category.name, name)
      const manifest = join(dir, 'package.json')
      if (!existsSync(manifest)) continue
      const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as { name: string; exports?: Record<string, unknown> }
      const entries = new Map<string, string>()
      for (const [subpath, target] of Object.entries(pkg.exports ?? {})) {
        const source = (target as { bun?: unknown } | null)?.bun
        if (typeof source === 'string' && SOURCE.test(source)) entries.set(subpath, join(dir, source))
      }
      out.set(pkg.name, { dir, entries })
    }
  }

  return out
}

const packages = workspaces()

function programOf(contents: ReadonlyMap<string, string>): ts.Program {
  const { config } = ts.readConfigFile(join(ROOT, 'tsconfig.json'), ts.sys.readFile)
  const { options: base } = ts.parseJsonConfigFileContent(config, ts.sys, ROOT)
  const options: ts.CompilerOptions = { ...base, noEmit: true, composite: false, incremental: false, declaration: false, allowJs: true, checkJs: false, skipLibCheck: true, customConditions: ['bun'], lib: ['lib.esnext.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'], types: ['node', 'bun'] }
  const host = ts.createCompilerHost(options, true)
  const { readFile, fileExists, getSourceFile } = host
  host.readFile = (f) => contents.get(f) ?? readFile(f)
  host.fileExists = (f) => contents.has(f) || fileExists(f)
  host.getSourceFile = (f, target, ...rest) => {
    const text = contents.get(f)

    return text === undefined ? getSourceFile(f, target, ...rest) : ts.createSourceFile(f, text, target, true)
  }
  const cache = ts.createModuleResolutionCache(ROOT, (s) => s, options)
  // A template or a snippet does not depend on the package it imports, so `@pyreon/*` is resolved in the tree itself.
  host.resolveModuleNameLiterals = (specifiers, containing) =>
    specifiers.map(({ text }) => {
      const own = /^(@pyreon\/[^/]+)(\/.*)?$/.exec(text)
      const entry = own && packages.get(own[1]!)?.entries.get(own[2] ? `.${own[2]}` : '.')
      if (entry) return { resolvedModule: { resolvedFileName: entry, extension: extname(entry), isExternalLibraryImport: false } }

      return ts.resolveModuleName(text, containing, options, host, cache)
    })

  return ts.createProgram([...contents.keys()], options, host)
}

/** The declarations a package exports: `link` leaves them alone, they change only when the list says so. */
function publicDeclarations(program: ts.Program): Set<ts.Node> {
  const checker = program.getTypeChecker()
  const out = new Set<ts.Node>()
  for (const { entries } of packages.values()) {
    for (const entry of entries.values()) {
      const sf = program.getSourceFile(entry)
      const symbol = sf && checker.getSymbolAtLocation(sf)
      for (const exported of symbol ? checker.getExportsOfModule(symbol) : []) {
        const real = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported
        for (const d of real.declarations ?? []) out.add(d)
      }
    }
  }

  return out
}

const isTestOrApp = (path: string): boolean => /(?:^|\/)(?:tests?|__tests__|e2e|examples|docs|templates|scripts)\//.test(path)

/** Code inside another file: a Markdown fence, or a string that holds a program (a compiler fixture, a manifest example). */
interface Snippet {
  path: string
  /** Where the code starts in the file. */
  start: number
  code: string
}

const FENCE = /^([ \t]*)```(tsx?|jsx?|typescript|javascript)\b[^\n]*\n([\s\S]*?)^\1```/gm

function fences(path: string, text: string): Snippet[] {
  return [...text.matchAll(FENCE)].map((m) => ({ path, start: m.index + m[0].indexOf('\n') + 1, code: m[3]! }))
}

/** Template strings without `${}` that import a package, and the `example` strings of a manifest. */
function strings(path: string, text: string): Snippet[] {
  if (!/@pyreon\/|manifest/.test(text) && !path.endsWith('/manifest.ts')) return []
  const out: Snippet[] = []
  const visit = (n: ts.Node): void => {
    if (ts.isNoSubstitutionTemplateLiteral(n)) {
      const start = n.getStart() + 1
      // The same length, so a position in the code is a position in the file.
      const code = text.slice(start, n.getEnd() - 1).replace(/\\(?=[`$\\])/g, ' ')
      const example = ts.isPropertyAssignment(n.parent) && n.parent.name.getText() === 'example'
      if (example || /\bfrom ['"]@pyreon\//.test(code)) out.push({ path, start, code })
    }
    n.forEachChild(visit)
  }
  ts.createSourceFile(path, text, ts.ScriptTarget.ESNext, true).forEachChild(visit)

  return out
}

/** The package a page or a manifest is about: an untyped `form` in it is that package's. */
function aboutPackage(path: string): string | undefined {
  if (ABOUT[path] !== undefined) return ABOUT[path]
  const page = /^docs\/src\/content\/docs\/([\w-]+)\.md$/.exec(path)?.[1]
  if (page !== undefined) return packages.has(`@pyreon/${page}`) ? `@pyreon/${page}` : undefined
  const dir = /^(packages\/[^/]+\/[^/]+)\/(?:README\.md|src\/manifest\.ts)$/.exec(path)?.[1]

  return dir && [...packages].find(([, w]) => w.dir === join(ROOT, dir))?.[0]
}

function lineAt(text: string, position: number): number {
  return text.slice(0, position).split('\n').length
}

function renameSources(paths: readonly string[], pages: readonly string[], next: Map<string, string>): Place[] {
  const textOf = (p: string): string => next.get(p) ?? readFileSync(join(ROOT, p), 'utf8')
  const contents = new Map(paths.map((p) => [join(ROOT, p), textOf(p)]))
  const snippets = new Map<string, Snippet>()
  for (const s of [...pages.flatMap((p) => fences(p, textOf(p))), ...paths.flatMap((p) => strings(p, textOf(p)))]) {
    snippets.set(`${join(ROOT, s.path)}.at${s.start}.tsx`, s)
  }
  for (const [name, { code }] of snippets) contents.set(name, code)
  const program = programOf(contents)
  const shown = publicDeclarations(program)
  const mayLink = (d: ts.Declaration): boolean => {
    const path = relative(ROOT, d.getSourceFile().fileName)
    if (path.startsWith('..') || path.includes('node_modules/') || KEEP.test(path)) return false
    // An object literal is a value, not a declared shape: it follows the type it is written for.
    if (ts.isObjectLiteralElementLike(d)) return true

    return isTestOrApp(path) || ts.findAncestor(d, (n) => shown.has(n)) === undefined
  }
  const files = [...contents.keys()].flatMap((name) => program.getSourceFile(name) ?? [])
  const assume = (fileName: string): string | undefined => aboutPackage(snippets.get(fileName)?.path ?? relative(ROOT, fileName))
  // A fixture of a package may have a `Theme` of its own.
  const isExport = (d: ts.Declaration): boolean => !isTestOrApp(relative(ROOT, d.getSourceFile().fileName))
  const out = renameNames({ ts, program, files, changes: [...NAME_CHANGES, ...INSIDE], link: true, mayLink, isExport, assume })
  // A file and the strings in it are changed together: both are positions in the same text.
  const edits = new Map<string, Edit[]>()
  for (const f of out.files) {
    const snippet = snippets.get(f.fileName)
    const path = snippet?.path ?? relative(ROOT, f.fileName)
    const offset = snippet?.start ?? 0
    edits.set(path, [...(edits.get(path) ?? []), ...f.edits.map((e) => ({ ...e, start: e.start + offset, end: e.end + offset }))])
  }
  for (const path of [...paths, ...pages]) {
    const made = edits.get(path) ?? []
    const text = textOf(path)
    const kept = ON_PURPOSE[path]
    const list = [...made, ...renameText(path, text, packageAt(ROOT, path, packages), made)].filter((e) => kept?.test(text.split('\n')[lineAt(text, e.start) - 1]!) !== true)
    if (list.length > 0) edits.set(path, list)
    else edits.delete(path)
  }
  const texts = new Map([...edits].map(([path, list]) => [path, edited(textOf(path), list)]))

  const byHand = out.byHand.map((n) => {
    const snippet = snippets.get(n.fileName)
    if (snippet === undefined) return n
    const before = lineAt(textOf(snippet.path), snippet.start)

    return { ...n, fileName: join(ROOT, snippet.path), line: before + n.line - 1 }
  })
  for (const [path, text] of texts) next.set(path, text)

  return byHand
}

function main(): void {
  const write = process.argv.includes('--write')
  const report = process.argv.find((a) => a.startsWith('--report='))?.slice('--report='.length)
  const only = process.argv.find((a) => a.startsWith('--only='))?.slice('--only='.length).split(',') ?? ['']
  if (write && only[0] !== '') throw new Error('[Pyreon] --write needs the whole tree: leave --only out')
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0').filter((p) => p !== '' && only.some((o) => p.startsWith(o)) && !KEEP.test(p) && existsSync(join(ROOT, p)))
  const next = new Map<string, string>()
  for (const path of tracked.filter((p) => /\.(?:[mc]?[jt]sx?|css|md|mdx|html|json)$/.test(p))) {
    const before = readFileSync(join(ROOT, path), 'utf8')
    const after = renameCss(before, NAME_CHANGES)
    if (after !== before) next.set(path, after)
  }
  const sources = tracked.filter((p) => SOURCE.test(p) && !p.endsWith('.d.ts'))
  const byHand = renameSources(sources, tracked.filter((p) => /\.mdx?$/.test(p)), next)
  const left = byHand.map((n) => ({ path: relative(ROOT, n.fileName), line: n.line, message: n.message })).sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line)
  if (write) for (const [path, text] of next) writeFileSync(join(ROOT, path), text)
  if (report) writeFileSync(report, `${JSON.stringify({ changed: [...next.keys()].sort(), left }, null, 2)}\n`)
  console.log(`${next.size} files ${write ? 'changed' : 'would change'}, ${left.length} places left to look at`)
}

if (import.meta.main) main()
