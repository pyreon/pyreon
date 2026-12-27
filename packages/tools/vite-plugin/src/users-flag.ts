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
 * When the search cannot tell, the code stays in, and the build log says which
 * file is behind that. The option `users` answers instead of the search.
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
import type { PyreonPluginApi } from './index'
import { isInstalled } from './installed-packages'
import { parseOxc } from './oxc-parse'
import { dependencyNames, findInDependencies, noteDoubts, type SourceMatch, treeMatches } from './project-files'

export const USERS_FLAG = 'globalThis.__PYREON_USERS__'

/**
 * What another plugin knows about the users of the app: the `api.pyreonUsers`
 * of zero. `said`: its option `users`. `doubts`: what it could not look into
 * in a search of its own, one text each.
 */
export interface KnownUsers {
  said: boolean | undefined
  doubts: readonly string[]
}

interface PluginLike {
  name: string
  api?: Partial<PyreonPluginApi> & { pyreonUsers?: KnownUsers }
}

/** The option `users`, and the plugin it was given to. */
function saidUsers(plugins: readonly PluginLike[]): { users: boolean | undefined; plugin: string } {
  const own = plugins.find(({ name, api }) => name === 'pyreon' && api?.pyreonOptions?.users !== undefined)?.api?.pyreonOptions?.users
  const zeros = plugins.find(({ api }) => api?.pyreonUsers !== undefined)?.api?.pyreonUsers?.said
  const zero = plugins.some(({ name }) => name === 'pyreon-zero')

  return own === undefined ? { users: zeros, plugin: zero ? 'zero()' : 'pyreon()' } : { users: own, plugin: 'pyreon()' }
}

/** A production build of an app: not of a server or a library, not one that is watched, and no Storybook. */
function buildsAnApp({ command, build, plugins }: ResolvedConfig): boolean {
  return command === 'build' && !build.ssr && !build.lib && !build.watch && !plugins.some(({ name }) => name.startsWith('storybook:'))
}

/** Why code that nobody can see here may call Pyreon in this environment. */
function openTo({ build }: ResolvedConfig['environments'][string], shared: boolean): string[] {
  const open: string[] = []
  if (shared) open.push('a module federation shares Pyreon with other builds, or does not say what it shares')
  // It may leave Pyreon itself to the browser, a copy that knows nothing of the flag.
  if (build.rolldownOptions.external !== undefined) open.push('`build.rolldownOptions.external` leaves modules to the browser')

  return open
}

/**
 * Writes the flag into the browser builds of a resolved config, as the app says
 * (`users`), or as its files do. Returns what it wrote, nothing when the name stays.
 */
export function defineUsers(config: ResolvedConfig): Record<string, string> {
  if (!buildsAnApp(config)) return {}
  const { plugins } = config
  const told: Record<string, string> = {}
  const said = saidUsers(plugins)
  const shared = sharesPyreon(plugins)
  const doubts = plugins.flatMap(({ api }: PluginLike) => api?.pyreonUsers?.doubts ?? [])
  let found: boolean | undefined
  const reasons = new Set<string>()
  for (const environment of Object.values(config.environments)) {
    if (environment.consumer !== 'client') continue
    const given: unknown = environment.define?.[USERS_FLAG]
    const open = openTo(environment, shared)
    let has = said.users
    if (has === undefined && given !== undefined && (open.length === 0 || String(given) !== 'false')) has = String(given) !== 'false'
    if (has === undefined) {
      found ??= mayHaveUsers(projectDir(config), outputDirs(config), doubts)
      has = found || open.length > 0
      // Found without a doubt: the app has users, and there is nothing to say.
      if (!found || doubts.length > 0) for (const why of [...open, ...doubts]) reasons.add(why)
    }
    environment.define = { ...environment.define, [USERS_FLAG]: String(has) }
    // One server may answer for all of them.
    if (told[USERS_FLAG] !== 'true') told[USERS_FLAG] = String(has)
  }
  if (reasons.size > 0) config.logger.info(whyItStays([...reasons], said.plugin))

  return told
}

/** The line for the build log. It names three reasons at most. */
function whyItStays(reasons: readonly string[], plugin: string): string {
  const more = reasons.length > 3 ? ` (and ${reasons.length - 3} more)` : ''

  return (
    `[Pyreon] The build keeps the code for signing a user out, because it cannot tell whether the app needs it: ${reasons.slice(0, 3).join('; ')}${more}. ` +
    `If nobody signs out, set \`users: false\` in the options of ${plugin} in the Vite config. \`users: true\` keeps the code without this line.`
  )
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
 * second one on a page throws. An app that says `users: false` has answered that
 * itself: for it only the two in its own files count.
 */
export const checkUsers: Extract<NonNullable<Plugin['generateBundle']>, { handler: unknown }> = {
  order: 'pre',
  handler(_options, bundle) {
    if (!isWithoutUsers(this)) return
    const { users } = saidUsers(this.environment.config.plugins)
    for (const file of Object.values(bundle)) {
      if (file.type !== 'chunk') continue
      if (usesReset(file.code)) stopAt(this, file.fileName)
      // A server build leaves packages outside as a rule: there the names it imports say it (`usesReset`).
      if (this.environment.config.consumer !== 'client') continue
      const outside = [...file.imports, ...file.dynamicImports].filter((name) => !(name in bundle))
      const pyreon = outside.find((name) => name.includes('@pyreon/'))
      if (pyreon !== undefined && users === undefined) {
        stop(this, `${file.fileName} loads ${JSON.stringify(pyreon)} from outside the build, so nobody can tell whether something else on the page signs a user out with it. Keep it in the bundle, or say that the app has users.`)
      }
      // Not seen: all of a module (`import * as r`, `import('…').then(({ resetScope }) => …)`), where the name may be in a text only,
      // and a relative address (`external: 'relative'`), which the code writes from its own folder and `imports` does not.
      if (outside.length > 0 && importsOf(file.code, 'chunk.js').some(({ from, name }) => outside.includes(from ?? '') && RESET_NAME.test(name ?? ''))) {
        stopAt(this, file.fileName)
      }
    }
  },
}

/** The same for the files as they were written, with what the other plugins made of them or added: a chunk, a script or a page. */
export function checkWritten(context: HookContext, bundle: Bundle): void {
  if (!isWithoutUsers(context)) return
  for (const file of Object.values(bundle)) {
    const found = file.type === 'chunk' ? usesReset(file.code) : /\.(?:[cm]?js|html?)$/.test(file.fileName) && hasReset(textOf(file.source))
    if (found) stopAt(context, file.fileName)
  }
}

const isWithoutUsers = ({ environment }: HookContext): boolean => String(environment.config.define?.[USERS_FLAG]) === 'false'

const textOf = (source: string | Uint8Array): string => (typeof source === 'string' ? source : new TextDecoder().decode(source))

function stop(context: HookContext, why: string): never {
  const { plugin } = saidUsers(context.environment.config.plugins)

  return context.error(`[Pyreon] ${why} This build leaves out what a sign-out needs. Set \`users: true\` in the options of ${plugin} in the Vite config and build again.`)
}

/** Stops at a file with one of the two in it: against what the app says, or against what the search found. */
function stopAt(context: HookContext, fileName: string): never {
  const { users, plugin } = saidUsers(context.environment.config.plugins)
  const uses = `${fileName} uses resetScope() or <UserScope>, itself or through a sign-in of \`@pyreon/auth\``
  if (users === false) {
    return context.error(`[Pyreon] ${uses}, but \`users: false\` in the options of ${plugin} in the Vite config says that nobody signs out. This build leaves out what a sign-out needs. Take the option out and build again.`)
  }

  return stop(
    context,
    `${uses}, but they were not found in the app: they come from generated code, from a file outside the project, or from a dependency that does not list the \`@pyreon/*\` package it uses in its package.json.`,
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

/** The names of the reset: only an app with users has them. */
const RESET = /\b(?:resetScope|registerReset|resetSignal|UserScope|perUser)\b/
/** `@pyreon/auth` in a text, and the switch that lets a page carry Pyreon twice: the other copy may sign the user out. */
const AUTH_TEXT = /['"`]@pyreon\/auth\b/
const TWICE = /\bPYREON_SINGLE_INSTANCE\b/
/** What is worth a look into the imports of a file. */
const LOADS = /['"`]@pyreon\/|\bimport\s*\(|\bimport\s*\/\*/

/** Why nobody can tell what an import brings, if so: everything of a package that can sign a user out, or a module that is only known when it runs. */
function openImport({ from, name }: Import): string | undefined {
  if (from === null) return 'loads a module whose name is only known when it runs'
  if (from.startsWith('@pyreon/auth/')) return `imports \`${from}\``

  return name === null && (HAS_RESET.test(from) || from === '@pyreon/auth') ? `takes everything of \`${from}\`` : undefined
}

/**
 * Whether a source file says that the app has users: it has a name of the reset
 * outside its comments, or a sign-in of `@pyreon/auth`. What leaves that open
 * goes to `doubt`: an import nobody can tell the content of (`openImport`),
 * `'@pyreon/auth'` anywhere else in it, or a file that cannot be parsed.
 */
function saysUsers(source: string, file: string, doubt: (why: string) => void): boolean {
  if (!RESET.test(source) && !TWICE.test(source) && !LOADS.test(source)) return false
  const told: Range[] = []
  let imports: Import[]
  try {
    imports = importsOf(source, file, told)
  } catch {
    doubt('cannot be parsed')

    return false
  }
  let code = ''
  let at = 0
  for (const { start, end } of told.toSorted((a, b) => a.start - b.start)) {
    code += source.slice(at, start)
    at = end
  }
  code += source.slice(at)
  if (RESET.test(code) || imports.some(({ from, name }) => from === '@pyreon/auth' && name !== null && SIGN_IN_NAME.test(name))) return true
  const open = imports.map(openImport).find((why) => why !== undefined)
  if (open !== undefined) doubt(open)
  else if (AUTH_TEXT.test(code)) doubt('names `@pyreon/auth` outside of an import')
  else if (TWICE.test(code)) doubt('names `PYREON_SINGLE_INSTANCE`, with which a page can carry Pyreon twice')

  return false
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
 *
 * `doubts`: gets a text for each place that left it open, and is empty when
 * something says for certain that the app has users. One that is in it before
 * the search counts as well.
 */
export function mayHaveUsers(root: string, outputs: readonly string[] = [join(root, 'dist')], doubts: string[] = []): boolean {
  const doubt = noteDoubts(root, doubts)
  const says: SourceMatch = (source, _file, path) => saysUsers(source, path, (why) => doubt(path, why))
  const certain =
    treeMatches(root, says, outputs, doubt) ||
    findInDependencies(root, isPyreon, (found, from, missing) => {
      const list = join(from, 'package.json')
      if (found === null) {
        doubt(list, missing === undefined ? 'is missing or cannot be read' : `lists \`${missing}\`, which is not installed`)

        return false
      }
      const { dir, pkg } = found
      // The sources of a workspace package may use its devDependencies, as those of the app may.
      const names = dependencyNames(dir === root || !isInstalled(dir) ? pkg : { ...pkg, devDependencies: {} })
      // Listed, but no source names it: an alias or a plugin brings it, or a script in the HTML. Nobody sees here what of it.
      if (names.includes('@pyreon/auth') && !treeMatches(dir, AUTH_TEXT, outputs)) doubt(list, 'lists `@pyreon/auth`, and no source names it')

      return dir !== root && names.some(isPyreon) && treeMatches(dir, says, [], doubt)
    })
  if (certain) doubts.length = 0

  return certain || doubts.length > 0
}
