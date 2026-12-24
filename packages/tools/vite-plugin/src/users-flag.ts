/**
 * `globalThis.__PYREON_USERS__`: whether the app has users that sign out.
 *
 * With `false` the packages leave out what `resetScope()` and `<UserScope>`
 * need: nothing registers for a reset, and a `resetScope()` that is called all
 * the same loads the page again, as one that failed does (`WithUsers` in
 * `@pyreon/reactivity`). Each sign-out would cost that, so the sources only say
 * when to leave it out: the finished files are checked as well, and a build
 * that has one of the two in it all the same fails.
 *
 * It is the app that knows. The name stays as it is, and the code stays in, in
 * a library (`build.lib`: the app that uses it decides), in Storybook and in a
 * build that keeps watching (both show sources that were not there when the
 * search ran), in the dev server and in tests, and in a server build: its
 * packages may stay outside of it. A config that defines the name itself is
 * taken at its word, and its files are checked all the same.
 */
import { existsSync } from 'node:fs'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { _NO_USERS } from '@pyreon/reactivity/internal'
import type { Plugin, ResolvedConfig } from 'vite'
import { configuredOutputDirs, recordedOutputDirs } from './build-output-dirs'
import { isInstalled } from './installed-packages'
import { parseOxc } from './oxc-parse'
import { dependencyNames, findInDependencies, treeMatches } from './project-files'

export const USERS_FLAG = 'globalThis.__PYREON_USERS__'

/**
 * Writes the flag into the browser builds of a resolved config. `users`: the
 * option of the plugin. Returns what it wrote, nothing when the name stays.
 */
export function defineUsers(config: ResolvedConfig, users: true | undefined): Record<string, string> {
  const { command, build, plugins } = config
  if (command !== 'build' || build.ssr || build.lib || build.watch || plugins.some(({ name }) => name.startsWith('storybook:'))) return {}
  const told: Record<string, string> = {}
  const shared = sharesPyreon(plugins)
  let found: boolean | undefined
  for (const environment of Object.values(config.environments)) {
    if (environment.consumer !== 'client') continue
    const given: unknown = environment.define?.[USERS_FLAG]
    // It may leave Pyreon itself to the browser, a copy that knows nothing of the flag.
    const has =
      users === true ||
      shared ||
      environment.build.rolldownOptions.external !== undefined ||
      (given === undefined ? (found ??= mayHaveUsers(projectDir(config), outputDirs(config))) : String(given) !== 'false')
    environment.define = { ...environment.define, [USERS_FLAG]: String(has) }
    // One server may answer for all of them.
    if (told[USERS_FLAG] !== 'true') told[USERS_FLAG] = String(has)
  }

  return told
}

/**
 * Whether a module federation shares Pyreon with other builds: what those call
 * nobody can see here. `@module-federation/vite` keeps its options on one of
 * its plugins. A federation that does not say what it shares may share it.
 */
function sharesPyreon(plugins: readonly (Plugin & { _options?: { shared?: unknown } })[]): boolean {
  const federation = plugins.filter(({ name }) => name.includes('federation'))
  const lists = federation.flatMap(({ _options }) => (_options?.shared ? [_options.shared] : []))

  return federation.length > 0 && (lists.length === 0 || JSON.stringify(lists).includes('@pyreon/'))
}

/** What the hooks of a build are called with. */
type HookContext = ThisParameterType<Extract<NonNullable<Plugin['generateBundle']>, { handler: unknown }>['handler']>
type Bundle = Parameters<Extract<NonNullable<Plugin['generateBundle']>, { handler: unknown }>['handler']>[1]

/**
 * Stops a build without users that has `resetScope` or `<UserScope>` in it all
 * the same. Before any other plugin changes the files: one that moves the code
 * into the HTML deletes the chunk. That is also when an import of a file that
 * is not among them is one the browser loads from elsewhere. If that is Pyreon,
 * the app shares it with code nobody can look into. A plugin can give Pyreon an
 * address that does not name it: then the names that are imported from there say
 * it. Any other module would need a Pyreon of its own to sign a user out, and a
 * second one on a page throws.
 */
export const checkUsers: Extract<NonNullable<Plugin['generateBundle']>, { handler: unknown }> = {
  order: 'pre',
  handler(_options, bundle) {
    if (!isWithoutUsers(this)) return
    for (const file of Object.values(bundle)) {
      if (file.type !== 'chunk') continue
      if (usesReset(file.code)) stop(this, `${file.fileName} uses ${MISSED}`)
      // A server build leaves packages outside as a rule: there the names it imports say it (`usesReset`).
      if (this.environment.config.consumer !== 'client') continue
      const outside = [...file.imports, ...file.dynamicImports].filter((name) => !(name in bundle))
      const pyreon = outside.find((name) => name.includes('@pyreon/'))
      if (pyreon !== undefined) {
        stop(this, `${file.fileName} loads ${JSON.stringify(pyreon)} from outside the build, so nobody can tell whether something else on the page signs a user out with it. Keep it in the bundle, or say that the app has users.`)
      }
      // Not seen: all of a module (`import * as r`, `import('…').then(({ resetScope }) => …)`), where the name may be in a text only,
      // and a relative address (`external: 'relative'`), which the code writes from its own folder and `imports` does not.
      if (outside.length > 0 && importsOf(file.code, 'chunk.js').some(({ from, name }) => outside.includes(from ?? '') && RESET_NAME.test(name ?? ''))) {
        stop(this, `${file.fileName} uses ${MISSED}`)
      }
    }
  },
}

/** The same for the files as they were written, with what the other plugins made of them or added: a chunk, a script or a page. */
export function checkWritten(context: HookContext, bundle: Bundle): void {
  if (!isWithoutUsers(context)) return
  for (const file of Object.values(bundle)) {
    const found = file.type === 'chunk' ? usesReset(file.code) : /\.(?:[cm]?js|html?)$/.test(file.fileName) && hasReset(textOf(file.source))
    if (found) stop(context, `${file.fileName} uses ${MISSED}`)
  }
}

const MISSED =
  'resetScope() or <UserScope>, itself or through a sign-in of `@pyreon/auth`, but they were not found in the app: they come from generated code, from a file outside the project, or from a ' +
  'dependency that does not list the `@pyreon/*` package it uses in its package.json.'

const isWithoutUsers = ({ environment }: HookContext): boolean => String(environment.config.define?.[USERS_FLAG]) === 'false'

const textOf = (source: string | Uint8Array): string => (typeof source === 'string' ? source : new TextDecoder().decode(source))

function stop(context: HookContext, why: string): never {
  const plugin = context.environment.config.plugins.some(({ name }) => name === 'pyreon-zero') ? 'zero' : 'pyreon'

  return context.error(
    `[Pyreon] ${why} This build leaves out what a sign-out needs. Set \`users: true\` in the options of ${plugin}() in the Vite config and build again.`,
  )
}

/** The folder with the package.json of the app: its root, or the one of its config when the root is a folder in it (`root: 'src'`). */
function projectDir({ root, configFile }: ResolvedConfig): string {
  const dir = configFile ? dirname(configFile) : root
  const way = relative(dir, root)

  return existsSync(join(root, 'package.json')) || way.startsWith('..') || isAbsolute(way) ? root : dir
}

/** Where this build and the ones before it write. Not `public/`, which is written by hand, nor a folder with the sources in it. */
function outputDirs(config: ResolvedConfig): string[] {
  const dirs = [...configuredOutputDirs({ ...config, publicDir: '' }), ...recordedOutputDirs(config.cacheDir)]

  return dirs.filter((dir) => relative(dir, config.root).startsWith('..'))
}

/** What a sign-out calls, or an app with users renders. */
const RESET_NAME = /^(?:resetScope|UserScope)$/
/** The packages that export the two: all of another one (`import('@pyreon/styler')`) holds neither. */
const HAS_RESET = /^@pyreon\/(?:reactivity|core)$/
/** What signs a user in and out in `@pyreon/auth`. The rest of it (sessions, codes, tokens, guards) clears nothing. */
const SIGN_IN_NAME = /^(?:createAuth|useOidc)$/

/** Whether an import may bring such a sign-in: by its name, with all of the package, or from an entry that is not known here. */
const bringsSignIn = ({ from, name }: Import): boolean =>
  from === '@pyreon/auth' ? name === null || SIGN_IN_NAME.test(name) : from !== null && from.startsWith('@pyreon/auth/')

/**
 * Whether a finished chunk of a build without users has `resetScope` or
 * `<UserScope>` in it. Built in, both carry `_NO_USERS`.
 * In a server build the packages may stay outside: then the import says so,
 * or an import of a sign-in of `@pyreon/auth`. It is read from the module record,
 * because a page of documentation has such a line in a string.
 */
export function usesReset(code: string): boolean {
  if (hasReset(code)) return true
  if (!/['"`]@pyreon\//.test(code)) return false
  const named = /\b(?:resetScope|UserScope)\b/.test(code)

  return importsOf(code, 'chunk.js').some((one) => {
    const { from, name } = one
    if (from === null || !isPyreon(from)) return false

    return bringsSignIn(one) || (name === null ? named && HAS_RESET.test(from) : RESET_NAME.test(name))
  })
}

const hasReset = (text: string): boolean => text.includes(_NO_USERS)

/**
 * One import of a module. `from`: `null` when it is only known when it runs.
 * `name`: `null` for all of the module (`import *`, `export *`, `import()`).
 */
interface Import {
  from: string | null
  name: string | null
}

/** How a file is parsed: JSX counts in `.js` as well, as Vite takes it. */
function langOf(file: string): 'dts' | 'ts' | 'tsx' | 'jsx' {
  if (/\.d\.[mc]?ts$/.test(file)) return 'dts'
  if (/\.[mc]?ts$/.test(file)) return 'ts'

  return file.endsWith('.tsx') ? 'tsx' : 'jsx'
}

interface Range {
  start: number
  end: number
}

/**
 * Every import of a module that loads something (an `import type` does not).
 * Throws when the file has a syntax error. `told`: gets what is not code that
 * could say more, the comments and the module names of these imports.
 */
function importsOf(source: string, file: string, told: Range[] = []): Import[] {
  const { errors, module, comments } = parseOxc(file, source, { sourceType: 'module', lang: langOf(file) })
  if (errors.length > 0) throw new Error(errors[0]!.message)
  told.push(...comments)
  const imports: Import[] = []
  for (const { moduleRequest, entries } of module.staticImports) {
    told.push(moduleRequest)
    if (entries.length === 0) imports.push({ from: moduleRequest.value, name: '' })
    for (const { importName, isType } of entries) {
      if (!isType) imports.push({ from: moduleRequest.value, name: importName.kind === 'NamespaceObject' ? null : (importName.name ?? 'default') })
    }
  }
  for (const { entries } of module.staticExports) {
    for (const { moduleRequest, importName, isType } of entries) {
      if (moduleRequest) told.push(moduleRequest)
      if (moduleRequest && !isType) imports.push({ from: moduleRequest.value, name: importName.name })
    }
  }
  for (const { moduleRequest } of module.dynamicImports) {
    const text = source.slice(moduleRequest.start, moduleRequest.end)
    // A template that starts in the project (`./pages/${name}.ts`) is one Vite resolves when it builds.
    const known = /^(['"`])((?:(?!\1|\$\{|\\).)*)\1$/.exec(text)?.[2] ?? /^`(\.\.?\/)/.exec(text)?.[1]
    imports.push({ from: known ?? null, name: null })
  }

  return imports
}

/** The names of the reset, `@pyreon/auth` in a text, and the switch that lets a page carry Pyreon twice: the other copy may sign the user out. */
const USERS_NAME = /\b(?:resetScope|registerReset|resetSignal|UserScope|perUser|PYREON_SINGLE_INSTANCE)\b|['"`]@pyreon\/auth\b/
/** What is worth a look into the imports of a file. */
const LOADS = /['"`]@pyreon\/|\bimport\s*\(|\bimport\s*\/\*/

/**
 * Whether a source file says that the app has users, or leaves it open: it has
 * a name of the reset outside its comments, a sign-in of `@pyreon/auth`, takes
 * everything of the package that has `resetScope` or `<UserScope>`, or loads a
 * module whose name is only known when it runs. So does one that has
 * `'@pyreon/auth'` anywhere else, or that cannot be parsed.
 */
function saysUsers(source: string, file: string): boolean {
  if (!USERS_NAME.test(source) && !LOADS.test(source)) return false
  try {
    const told: Range[] = []
    const open = importsOf(source, file, told).some(
      (one) => one.from === null || bringsSignIn(one) || (one.name === null && HAS_RESET.test(one.from)),
    )
    if (open) return true
    let code = ''
    let at = 0
    for (const { start, end } of told.toSorted((a, b) => a.start - b.start)) {
      code += source.slice(at, start)
      at = end
    }

    return USERS_NAME.test(code + source.slice(at))
  } catch {
    return true
  }
}

const isPyreon = (name: string): boolean => name.startsWith('@pyreon/')

/**
 * Whether the app has users, or may have: a source of the project says so
 * (`saysUsers`), or one of any package it uses, at any depth, that itself uses
 * Pyreon. A package that is not installed where it should be, and one that
 * cannot be read, count as a yes. So does `@pyreon/auth` in a package.json
 * when no source of that package names it. Pyreon's own packages are not looked at
 * (`createAuth` and `useOidc` of `@pyreon/auth` and `@pyreon/zero/session` are
 * what signs out, and zero says it itself when an app has the last one), nor
 * are `outputs`, the folders that builds write to.
 */
export function mayHaveUsers(root: string, outputs: readonly string[] = [join(root, 'dist')]): boolean {
  if (treeMatches(root, saysUsers, outputs)) return true

  return findInDependencies(root, isPyreon, (found) => {
    if (found === null) return true
    const { dir, pkg } = found
    // The sources of a workspace package may use its devDependencies, as those of the app may.
    const names = dependencyNames(dir === root || !isInstalled(dir) ? pkg : { ...pkg, devDependencies: {} })
    // Listed, but no source names it: an alias or a plugin brings it, or a script in the HTML. Nobody sees here what of it.
    if (names.includes('@pyreon/auth') && !treeMatches(dir, /['"`]@pyreon\/auth\b/, outputs)) return true

    return dir !== root && names.some(isPyreon) && treeMatches(dir, saysUsers)
  })
}
