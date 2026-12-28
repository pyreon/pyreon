import { existsSync, readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { dirname, join } from 'node:path'
import type ts from 'typescript'
import type { ByHand } from '../types'
import { UpgradeStopped } from '../stop'
import { PUT_BACK } from './installed'

type TS = typeof ts

/** One tsconfig with the files it covers. */
interface Settings {
  options: ts.CompilerOptions
  files: ReadonlySet<string>
}

/** The project as TypeScript sees it: its own settings, the packages it has installed, and the text the codemods before made. */
export function programOf(ts: TS, root: string, contents: ReadonlyMap<string, string>): { program: ts.Program; resolves: (specifier: string, file: string) => boolean; hidesExports: (specifier: string, file: string) => boolean } {
  const settings = new ProjectSettings(ts, root)
  const options = settings.mostUsed([...contents.keys()])
  const host = ts.createCompilerHost(options, true)
  const { readFile, fileExists, getSourceFile } = host
  host.readFile = (f) => contents.get(f) ?? readFile(f)
  host.fileExists = (f) => contents.has(f) || fileExists(f)
  host.getSourceFile = (f, target, ...rest) => {
    const text = contents.get(f)

    return text === undefined ? getSourceFile(f, target, ...rest) : ts.createSourceFile(f, text, target, true)
  }
  const caches = new Map<ts.CompilerOptions, ts.ModuleResolutionCache>()
  // `paths` belong to the tsconfig a file is in, and one project can have several (Vite writes tsconfig.app.json).
  const resolve = (specifier: string, file: string, mode?: ts.ResolutionMode): ts.ResolvedModuleWithFailedLookupLocations => {
    const own = contents.has(file) ? settings.of(file) : options
    const cache = caches.get(own) ?? ts.createModuleResolutionCache(root, (s) => s, own)
    caches.set(own, cache)

    return ts.resolveModuleName(specifier, file, own, host, cache, undefined, mode)
  }
  host.resolveModuleNameLiterals = (specifiers, file, _redirected, _options, sf) =>
    specifiers.map((s) => resolve(s.text, file, ts.getModeForUsageLocation(sf, s, contents.has(file) ? settings.of(file) : options)))

  return {
    program: ts.createProgram([...contents.keys()], options, host),
    resolves: (specifier, file) => resolve(specifier, file).resolvedModule !== undefined,
    // `node` (also called `node10`) and `classic` do not read the `exports` of a package.
    hidesExports: (specifier, file) => {
      const own = { ...settings.of(file), module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler }

      return ts.resolveModuleName(specifier, file, own, host).resolvedModule !== undefined
    },
  }
}

class ProjectSettings {
  private readonly byDirectory = new Map<string, readonly Settings[]>()

  constructor(private readonly ts: TS, private readonly root: string) {}

  /** The settings of a file: of the nearest tsconfig, or of the one it refers to that has the file. */
  of(file: string): ts.CompilerOptions {
    const near = this.near(dirname(file))
    const found = near.find((s) => s.files.has(file)) ?? near.find((s) => s.files.size > 0) ?? near[0]

    return found?.options ?? this.complete({})
  }

  /** The settings that most of the files have: what holds for the whole program is taken from there. */
  mostUsed(files: readonly string[]): ts.CompilerOptions {
    const count = new Map<ts.CompilerOptions, number>()
    for (const f of files) count.set(this.of(f), (count.get(this.of(f)) ?? 0) + 1)
    const [first] = [...count].sort((a, b) => b[1] - a[1])

    return first?.[0] ?? this.complete({})
  }

  private near(directory: string): readonly Settings[] {
    const known = this.byDirectory.get(directory)
    if (known) return known
    const path = ['tsconfig.json', 'jsconfig.json'].map((name) => join(directory, name)).find((p) => existsSync(p))
    const above = dirname(directory)
    let found: readonly Settings[]
    if (path) found = this.read(path, new Set())
    else if (directory === this.root || above === directory) found = [{ options: this.complete({}), files: new Set() }]
    else found = this.near(above)
    this.byDirectory.set(directory, found)

    return found
  }

  private read(path: string, seen: Set<string>): Settings[] {
    if (seen.has(path) || !existsSync(path)) return []
    seen.add(path)
    const { ts } = this
    const { config } = ts.readConfigFile(path, ts.sys.readFile)
    const { options, fileNames, projectReferences = [] } = ts.parseJsonConfigFileContent(config ?? {}, ts.sys, dirname(path), undefined, path)
    const own: Settings = { options: this.complete(options), files: new Set(fileNames) }

    return [own, ...projectReferences.flatMap((r) => this.read(ts.resolveProjectReferencePath(r), seen))]
  }

  private complete(options: ts.CompilerOptions): ts.CompilerOptions {
    const { ts } = this

    return {
      ...options,
      allowJs: true,
      checkJs: false,
      noEmit: true,
      composite: false,
      incremental: false,
      skipLibCheck: true,
      strictNullChecks: true,
      target: options.target ?? ts.ScriptTarget.ESNext,
      module: options.module ?? ts.ModuleKind.ESNext,
      moduleResolution: options.moduleResolution ?? ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.Preserve,
      jsxImportSource: options.jsxImportSource ?? '@pyreon/core',
    }
  }
}

/** Nothing an old name could come from: a style sheet, an image, `?raw`, a module of Node, Bun or a bundler. */
const NO_CODE = /\?|^(?:virtual:|bun(?::|$)|https?:)|\.(?!(?:[mc]?[jt]sx?)$)(?:css|scss|sass|less|styl|pcss|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|json|txt|md|wasm|mp[34]|webm)$/

export interface Unresolved extends ByHand {
  fileName: string
}

/**
 * The imports TypeScript finds nothing for. Without a `@pyreon/*` package the types say nothing, so nothing could be
 * proven: the upgrade ends there. `isNew`: a path only the new version has, in a file that is migrated already.
 * `isRaised`: the package is there, in the new version, which does not have the path any more. A path that the file on disk
 * does not have was written by a codemod before this one, for the version the project goes to.
 */
export function unresolvedImports(
  ts: TS,
  project: ReturnType<typeof programOf>,
  files: readonly ts.SourceFile[],
  { isNew, isRaised, command }: { isNew: (specifier: string) => boolean; isRaised: (specifier: string, fileName: string) => boolean; command: string },
): Unresolved[] {
  const checker = project.program.getTypeChecker()
  const missing: string[] = []
  const hidden: string[] = []
  const gone: string[] = []
  const out: Unresolved[] = []
  for (const sf of files) {
    const seen = new Set<string>()
    for (const specifier of specifiersOf(ts, sf)) {
      const { text } = specifier
      if (seen.has(text) || NO_CODE.test(text) || isBuiltin(text) || isNew(text)) continue
      seen.add(text)
      // `declare module 'x'` in the project counts too.
      if (project.resolves(text, sf.fileName) || checker.getSymbolAtLocation(specifier) !== undefined) continue
      if (text.startsWith('@pyreon/') && !isOnDisk(ts, sf.fileName, text)) continue
      const line = sf.getLineAndCharacterOfPosition(specifier.getStart(sf)).line + 1
      if (text.startsWith('@pyreon/')) (project.hidesExports(text, sf.fileName) ? hidden : isRaised(text, sf.fileName) ? gone : missing).push(`\`${text}\` (${sf.fileName}:${line})`)
      else out.push({ fileName: sf.fileName, line, message: `\`${text}\` is not found, so its types are unknown: look here for old names in what comes from it` })
    }
  }
  if (gone.length > 0) stop(gone, `The installed version is a new one, without that path. ${PUT_BACK} the command below.`, command)
  if (missing.length > 0) stop(missing, 'Install the project first, with the versions it has now, then run the same command again. If it is installed, that version has no such path: correct the import.')
  if (hidden.length > 0) stop(hidden, 'The packages are installed, but `moduleResolution` in the tsconfig does not let TypeScript read their `exports`. Set it to `bundler` (with `"module": "esnext"`), or to `nodenext`, then run the same command again.')

  return out
}

function isOnDisk(ts: TS, fileName: string, path: string): boolean {
  const text = readFileSync(fileName, 'utf8')

  return text.includes(path) && specifiersOf(ts, ts.createSourceFile(fileName, text, ts.ScriptTarget.ESNext, true)).some((s) => s.text === path)
}

function stop(imports: readonly string[], fix: string, command?: string): never {
  const count = imports.length === 1 ? 'one import' : `${imports.length} imports`
  throw new UpgradeStopped(
    `[Pyreon] pyreon upgrade finds the renamed names by the types of the installed packages, and ${count} cannot be found: ${imports.slice(0, 5).join(', ')}${imports.length > 5 ? ' …' : ''}. ${fix}`,
    command,
  )
}

/** The module names a file imports, exports from, loads with `import()` or `require()`, or names in `import('x').T`. */
export function specifiersOf(ts: TS, sf: ts.SourceFile): ts.StringLiteralLike[] {
  const out: ts.StringLiteralLike[] = []
  const visit = (n: ts.Node): void => {
    let given: ts.Node | undefined
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) given = n.moduleSpecifier
    else if (ts.isImportTypeNode(n)) given = ts.isLiteralTypeNode(n.argument) ? n.argument.literal : undefined
    else if (ts.isExternalModuleReference(n)) given = n.expression
    else if (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && n.expression.text === 'require'))) given = n.arguments[0]
    if (given && ts.isStringLiteralLike(given)) out.push(given)
    n.forEachChild(visit)
  }
  sf.forEachChild(visit)

  return out
}
