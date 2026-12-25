/**
 * `pyreon add <pkg...>` — install one or more Pyreon packages and print the
 * exact setup to wire each one in (provider to add near the root + a usage
 * snippet), tailored per package from a curated recipe registry.
 *
 * It detects your package manager (bun / pnpm / yarn / npm) from
 * `packageManager` in package.json or from the lockfile,
 * so you don't have to remember which `add` command this project uses, and it
 * accepts bare names (`pyreon add query` == `pyreon add @pyreon/query`).
 *
 * It installs the version the project's other `@pyreon/*` packages are on, not
 * the newest one: they ask each other for exactly one version, so npm refuses a
 * newer package and Bun installs a second copy of what it needs. A version you
 * write yourself (`pyreon add query@0.60.1`) stays as it is.
 *
 * `--dry-run` prints what it WOULD do without installing; `--json` emits a
 * machine-readable plan.
 */
import { execFileSync } from 'node:child_process'
import {
  createTerm,
  finding as findingLines,
  formatElapsed,
  header,
  plural,
  type Term,
  verdict,
} from '@pyreon/ansi'
import { ADD_RECIPES, type AddRecipe } from './add-recipes'
import { detectPackageManager, type PackageManager } from './package-manager'
import { type Apart, type ProjectVersion, projectVersion, type Unsettled, waitsForInstall } from './project-version'

export interface AddOptions {
  packages: string[]
  cwd: string
  dryRun: boolean
  json: boolean
}

/** A usage or install error on stderr: `✗ pyreon add · problem`, then `fix:`, then `below` as it is: a command there is one line. */
const fail = (message: string, fix: string, below: readonly string[] = []): number => {
  const t = createTerm({ isTTY: Boolean(process.stderr.isTTY) })
  const lines = findingLines(t, { severity: 'error', source: 'pyreon add', message, fix }, { indent: 0, width: t.width })
  console.error([...lines, ...below.map((line) => `        ${line}`)].join('\n'))
  return 1
}

/** `query` → `@pyreon/query`; `@pyreon/query` → itself; other scopes pass through. */
export function normalizePackageName(input: string): string {
  if (input.startsWith('@')) return input
  return `@pyreon/${input}`
}

/** One package as the user wrote it, and what it says. */
interface Wanted {
  input: string
  name: string
  version: string | undefined
}

/** `query@0.60.1` → `@pyreon/query` and `0.60.1`; without a version of its own, `version` is undefined. */
export function parsePackage(input: string): { name: string; version: string | undefined } {
  const at = input.indexOf('@', 1)

  return at === -1
    ? { name: normalizePackageName(input), version: undefined }
    : { name: normalizePackageName(input.slice(0, at)), version: input.slice(at + 1) || undefined }
}

/** `@pyreon/query@0.59.1` for a package of ours without a version; every other one as it is written. */
export const inVersion = (name: string, project: ProjectVersion | undefined): string =>
  project && name.startsWith('@pyreon/') ? `${name}@${project.version}` : name

/** The recipe of a package, with the version of the project in its install line. */
function recipeFor(name: string, project: ProjectVersion | undefined): AddRecipe | undefined {
  const recipe = ADD_RECIPES[name]
  if (!recipe?.devDependencies) return recipe
  const packages = recipe.devDependencies.packages.map((dependency) => inVersion(dependency, project))

  return { ...recipe, devDependencies: { ...recipe.devDependencies, packages } }
}

/** What npm takes as the name of a new package in a scope. `../x` or `a b` would be something else to a package manager. */
const isPackageName = (name: string): boolean => /^@pyreon\/[a-z0-9~-][a-z0-9._~-]*$/.test(name) && name.length <= 214

/** A version, a range, a tag or an address. Quotes, `$`, a backtick, `\`, `!` and `%` are in none, and mean something inside quotes. */
const isVersionText = (version: string): boolean => /^[\w@/.+~^<>=|*:#&?, -]+$/.test(version)

/** For sh, zsh and PowerShell: `@pyreon/query@>=0.58 <0.61` needs quotes, `@pyreon/query@0.59.1` does not. */
const quoted = (argument: string): string => (/^[\w@/.+~-]+$/.test(argument) ? argument : `"${argument}"`)

/** What is wrong with the packages as they are written, and what to write instead. */
function mistakeIn(wanted: readonly Wanted[]): [problem: string, fix: string] | undefined {
  const others = wanted.filter(({ name }) => name.startsWith('@') && !name.startsWith('@pyreon/')).map(({ name }) => name)
  if (others.length > 0) {
    return [`pyreon add is for @pyreon/* packages; got ${others.join(', ')}.`, 'use your package manager directly for third-party packages']
  }
  const noName = wanted.find(({ name }) => !isPackageName(name))
  if (noName) return [`${JSON.stringify(noName.input)} is not the name of a package.`, 'name the packages: pyreon add query toast']
  const noVersion = wanted.find(({ version }) => version !== undefined && !isVersionText(version))

  return noVersion && [`${JSON.stringify(noVersion.version)} is not a version.`, `write one like ${noVersion.name}@0.60.1`]
}

/** With `overrides` or `resolutions` the installed version stays another one than the range, whatever is run. */
function wayOut(wanted: readonly Wanted[], { installed }: Unsettled): string[] {
  if (installed === null) return []
  const specs = wanted.map(({ name, version }) => quoted(`${name}@${version ?? installed}`))

  return ['If that changes nothing (`overrides`, `resolutions`), write the version:', `pyreon add ${specs.join(' ')}`]
}

function whyWaits({ name, range, installed, locked }: Unsettled): string {
  if (installed === null) return `package.json asks for ${name} ${range}, and it is not installed: the version to add to is not known yet.`
  const asks = locked === undefined ? `package.json asks for ${name} ${range}` : `the lockfile has ${name} ${locked}`

  return `${asks}, and ${installed} is installed: there is no one version to add to.`
}

function failWaiting(waits: Unsettled | Apart, pm: PackageManager, wanted: readonly Wanted[]): number {
  if (waits.step !== 'upgrade') return fail(whyWaits(waits), `run \`${pm[waits.step]}\` first, then this command again`, wayOut(wanted, waits))
  const ranges = waits.ranges.map(({ name, range }) => `${name} ${range}`).join(' and for ')

  return fail(
    `package.json asks for ${ranges}, and no one version is in both: there is none to add to.`,
    `run \`pyreon upgrade --write\`, then \`${pm.afterUpgrade}\`, then this command again`,
  )
}

export function add(opts: AddOptions): number {
  if (opts.packages.length === 0) {
    return fail('nothing to add', 'name the packages: pyreon add query toast')
  }

  const wanted = opts.packages.map((input): Wanted => ({ input, ...parsePackage(input) }))
  const mistake = mistakeIn(wanted)
  if (mistake) return fail(...mistake)
  const names = wanted.map(({ name }) => name)

  const pm = detectPackageManager(opts.cwd)
  const waits = waitsForInstall(opts.cwd)
  if (waits && wanted.some(({ version }) => version === undefined)) {
    return failWaiting(waits, pm, wanted)
  }
  const project = projectVersion(opts.cwd)
  const specs = wanted.map(({ name, version }) => (version === undefined ? inVersion(name, project) : `${name}@${version}`))
  const command = [pm.name, ...pm.addArgs, ...specs.map(quoted)].join(' ')
  // The line below the command speaks of the packages whose version was chosen here.
  const chosen = wanted.some(({ version }) => version === undefined) ? project : undefined

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          packages: names,
          packageManager: pm.name,
          command,
          version: project ?? null,
          dryRun: opts.dryRun,
          recipes: names.map((n) => ({ package: n, recipe: recipeFor(n, project) ?? null })),
        },
        null,
        2,
      ),
    )
    return 0
  }

  const started = performance.now()
  const t = createTerm()
  console.log(renderAddHeader(t, names, pm.name, command, chosen))
  if (!opts.dryRun) {
    try {
      execFileSync(pm.name, [...pm.addArgs, ...specs], { cwd: opts.cwd, stdio: 'inherit' })
    } catch {
      const newer = chosen ? [`A package that is newer than ${chosen.version} comes with \`pyreon upgrade\``] : []

      return fail('install failed', 'run it yourself:', [command, ...newer])
    }
  }
  console.log(renderAddGuide(t, names, { dryRun: opts.dryRun, pm: pm.name, elapsedMs: performance.now() - started, project }))
  return 0
}

/** First lines: what runs (`pyreon add · names · pm`), the exact install command, and where its version comes from. */
export const renderAddHeader = (t: Term, names: readonly string[], pm: string, command: string, project?: ProjectVersion): string =>
  [
    header(t, 'pyreon add', `${names.join(', ')} ${t.sym('bullet')} ${pm}`),
    `  ${t.dim('$')} ${command}`,
    ...(project ? versionLines(project).map((line) => `  ${t.dim(line)}`) : []),
  ].join('\n')

const versionLines = ({ version, from, installed }: ProjectVersion): string[] => [
  `${version} is ${installed ? `the installed version of ${from}` : `the range of ${from} in package.json`}: all @pyreon packages have to be on one version.`,
  '`pyreon upgrade --to <version> --write` raises them together.',
]

/**
 * After the install: per package, how to wire it in (provider, usage, docs
 * link), then the verdict. Code is printed uncoloured and unframed, so it
 * copies cleanly out of the terminal.
 */
export function renderAddGuide(
  t: Term,
  names: readonly string[],
  run: { dryRun: boolean; pm: string; elapsedMs: number; project?: ProjectVersion | undefined },
): string {
  const lines: string[] = []
  for (const name of names) {
    const recipe = recipeFor(name, run.project)
    lines.push('', `  ${t.bold(name)}${recipe ? ` ${t.dim(`${t.sym('bullet')} ${recipe.summary}`)}` : ''}`)
    if (!recipe) {
      lines.push(`    no setup recipe yet ${t.dim(t.sym('dash'))} see the docs`)
      lines.push(`    ${t.dim('docs')}  ${t.info('https://pyreon.dev/docs')}`)
      continue
    }
    if (recipe.provider) {
      lines.push(`    ${t.accent('1.')} Add the provider near your app root:`)
      lines.push(indent(recipe.provider.setup), indent(recipe.provider.wrap))
      lines.push(`    ${t.accent('2.')} Use it:`)
    } else {
      lines.push(`    ${t.accent(t.sym('step'))} Use it:`)
    }
    lines.push(indent(recipe.usage))
    if (recipe.devDependencies) {
      lines.push(`    ${t.accent(t.sym('step'))} Dev dependencies for ${recipe.devDependencies.for}:`)
      lines.push(indent(devInstallCommand(run.pm, recipe.devDependencies.packages)))
    }
    lines.push(`    ${t.dim('docs')}  ${t.info(`https://pyreon.dev${recipe.docs}`)}`)
  }
  lines.push('')
  lines.push(
    run.dryRun
      ? verdict(t, 'info', '--dry-run: nothing installed', [plural(names.length, 'package'), run.pm])
      : verdict(t, 'ok', `installed ${plural(names.length, 'package')}`, [run.pm, formatElapsed(run.elapsedMs)]),
  )
  return lines.join('\n')
}

/** The dev-dependency install line for a package manager (`bun add -d …`). */
export function devInstallCommand(pm: string, packages: readonly string[]): string {
  const flag = pm === 'npm' ? 'install -D' : pm === 'bun' ? 'add -d' : 'add -D'
  return `${pm} ${flag} ${packages.map(quoted).join(' ')}`
}

function indent(code: string): string {
  return code
    .split('\n')
    .map((l) => `      ${l}`)
    .join('\n')
}
