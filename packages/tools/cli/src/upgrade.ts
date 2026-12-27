/**
 * `pyreon upgrade` — align every `@pyreon/*` dependency to ONE version.
 *
 * Pyreon ships its packages on one synced version trajectory (changesets
 * fixed-group), so a project's `@pyreon/*` deps should all be the same
 * version. When they drift, the `registerSingleton` duplicate-instance guard
 * can fire at runtime. `pyreon info` DETECTS that skew; `pyreon upgrade` FIXES
 * it — rewriting the project's `package.json` ranges to a single target.
 *
 * It also runs the VERSIONED CODEMODS (`./codemods`) the upgrade crosses:
 * every codemod whose `introducedIn` lies in `(lowest declared version,
 * target]`. They are semantics-preserving source migrations for breaking
 * 0.x changes; a dry run lists the files each would change.
 *
 * Dry-run by default (prints the plan); `--write` applies. `./upgrade-plan`
 * reads and computes, `./upgrade-report` prints, `upgrade()` handles the flags
 * and the file write.
 */
import { accessSync, constants, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createTerm, finding, term } from '@pyreon/ansi'
import cliPkg from '../package.json' with { type: 'json' }
import { type Catalogs, catalogsOf, lookedUp, raiseCatalogs, rootWithCatalog } from './catalogs'
import { type CodemodResult, type IsDue, newestChange, runCodemods, selectCodemods, unreadCode } from './codemods'
import { UpgradeStopped } from './codemods/stop'
import { detectSkew, scanInstalledPyreon } from './info'
import { type NestedPackage, readWorkspace, usesPyreon, withMembers, type Workspace } from './nested-packages'
import { detectPackageManager } from './package-manager'
import { installedVersion } from './project-version'
import { followsInstall, rangeStart } from './range-start'
import { RAISED_ALREADY, upgradeCommand } from './upgrade-command'
import { catalogOf, collectDeclared, computeUpgradePlan, isCatalog, lowestDeclared, OTHER_FIELDS, type PlacedChange, rangesIn, readJson, resolveTarget, rewriteDeps, startsOf, usesCatalog } from './upgrade-plan'
import {
  codemodJson,
  muted,
  nothingToCompare,
  type OtherPackages,
  printBehind,
  printCodemods,
  printInstall,
  printNotCompared,
  printNoTarget,
  printOthers,
  printPlan,
  printStarts,
  printWhy,
  raisedAbove,
  reportNotWritten,
  type Why,
} from './upgrade-report'
import { compareReleases, compareVersions } from '@pyreon/version-order'

export { cleanVersion, computeUpgradePlan, lowestDeclared, resolveTarget, rewriteDeps, type UpgradeChange } from './upgrade-plan'

const { ok: green } = term
const colorEnabled = term.color

export interface UpgradeOptions {
  cwd?: string
  // Explicit `| undefined` — assigned from `getFlagValue` under exactOptionalPropertyTypes.
  to?: string | undefined
  exact?: boolean
  write?: boolean
  json?: boolean
}

/** One package of the run: its versions are raised, and the codemods read its code. */
interface Part {
  /** From the folder of the run, which is `''` itself. */
  folder: string
  /** `null` for the folder of the run. */
  nested: NestedPackage | null
  /** Its `@pyreon/*` dependencies as they are written. */
  declared: Record<string, string>
  /** The same, with the range of its catalog in place of each `catalog:`. */
  ranges: Record<string, string>
  /** The version its codemods start from. `null` when it names none. */
  from: string | null
}

const pathIn = (folder: string, path: string): string => (folder === '' ? path : `${folder}/${path}`)

/** What the command raises: `dependencies` and `devDependencies`, and a `catalog:` in any other field, since the catalog is raised. */
const raisedIn = (pkg: Record<string, unknown> | null): Record<string, string> => ({
  ...Object.fromEntries(Object.entries(rangesIn(pkg, OTHER_FIELDS)).filter(([, range]) => isCatalog(range))),
  ...collectDeclared(pkg),
})

function partOf(cwd: string, nested: NestedPackage | null, pkg: Record<string, unknown> | null, catalogs: Catalogs | undefined): Part {
  const folder = nested?.folder ?? ''
  const declared = catalogs ? raisedIn(pkg) : collectDeclared(pkg)
  const ranges = catalogs ? Object.fromEntries(Object.entries(declared).map(([name, range]) => [name, lookedUp(name, range, catalogs)])) : declared

  return { folder, nested, declared, ranges, from: lowestDeclared(ranges, join(cwd, folder)) }
}

const usesAny = (cwd: string, { declared }: Part, files: string[]): boolean => Object.keys(declared).length > 0 || usesPyreon(cwd, { files })

/**
 * The package in the folder, and with a catalog there all members that use `@pyreon/*`: the catalog belongs to all of them. One
 * that names no version has that of another package, so it is raised with the others.
 */
function partsOf(cwd: string, pkg: Record<string, unknown> | null, workspace: Workspace, catalogs: Catalogs | undefined): Part[] {
  const own = partOf(cwd, null, pkg, catalogs)
  if (!catalogs) return [own]
  const members = workspace.nested.filter(catalogs.isMember).map((p) => partOf(cwd, p, p.manifest, catalogs))

  return [own, ...members.filter((part) => usesAny(cwd, part, part.nested!.files))]
}

/** The versions to raise, each where it is written. Of the catalogs those that a package uses. */
function changesOf(parts: readonly Part[], catalogs: Catalogs | undefined, target: string, exact: boolean): PlacedChange[] {
  const inPackages = parts.flatMap(({ folder, declared }) => computeUpgradePlan(declared, target, exact).map((change) => ({ ...change, file: pathIn(folder, 'package.json') })))
  const used = new Set(parts.flatMap(({ declared }) => Object.values(declared).map(catalogOf)))
  const inCatalogs = (catalogs?.all ?? [])
    .filter(({ name }) => used.has(name))
    .flatMap(({ file, name, ranges }) => computeUpgradePlan(ranges, target, exact).map((change) => ({ ...change, file, catalog: name })))

  return [...inCatalogs, ...inPackages]
}

/** `file` of `cwd` with its changes. A `package.json` can have both: versions of its own, and catalogs. */
function raisedText(cwd: string, file: string, changes: readonly PlacedChange[]): string {
  const text = readFileSync(join(cwd, file), 'utf8')
  const own = changes.filter(({ catalog }) => catalog === undefined)
  const next = own.length === 0 ? text : `${JSON.stringify(rewriteDeps(JSON.parse(text) as Record<string, unknown>, own), null, 2)}\n`

  return own.length === changes.length ? next : raiseCatalogs(next, file, changes)
}

/**
 * The sources first and the versions last: codemods run between the declared version and the target, so when a file cannot be
 * written the next run still does the rest. Gives the reason when that happened.
 */
function writeAll(cwd: string, results: readonly CodemodResult[], changes: readonly PlacedChange[]): string | undefined {
  try {
    const files = [...new Set(changes.map(({ file }) => file))]
    const raised = files.map((file) => ({ file, text: raisedText(cwd, file, changes.filter((c) => c.file === file)) }))
    for (const r of results) for (const f of r.files) writeFileSync(join(cwd, f.path), f.next)
    // All versions or none.
    for (const { file } of raised) accessSync(join(cwd, file), constants.W_OK)
    for (const { file, text } of raised) writeFileSync(join(cwd, file), text)

    return undefined
  } catch (err) {
    return (err as Error).message
  }
}

/**
 * The newest version there is to go to from `target`, as far as this CLI knows. The CLI has the version of the packages, so
 * that is its own: a release candidate has the codemods of a release that is not published yet, and must not name it. Only in
 * this repository a codemod is ahead of the CLI, before the release that has both.
 */
export function newestKnown(target: string, cli: string = cliPkg.version, lastChange: string = newestChange()): string {
  const own = compareReleases(lastChange, cli) > 0 ? lastChange : cli

  return compareVersions(own, target) > 0 ? own : target
}

/**
 * Why no codemod ran when the declared versions are at the target already, and the one command that helps. Without `--to`
 * the target is the highest version in the project: the old one, for somebody who has just put the old versions back. So the
 * command goes to the newest version then.
 */
function whyNoCodemod(target: string, options: UpgradeOptions): Why {
  const to = options.to === undefined ? newestKnown(target) : target
  const goOn = to === target ? '' : ` To go on to ${to}, run the command below.`

  return {
    note: `No codemod ran: they run when this command raises the versions, and yours are at ${target}.${goOn} If you raised them by hand and the code is still the old one, put the old versions back first (${RAISED_ALREADY}) and install, then run the command below.`,
    command: upgradeCommand({ target: to, exact: options.exact }),
  }
}

/** This command cannot do its work in this project: that is printed, and nothing is written. */
function reportStopped(err: UpgradeStopped, isJson: boolean): number {
  const message = err.message.replace(/^\[Pyreon\] /, '')
  if (isJson) console.log(JSON.stringify({ ok: false, reason: 'stopped', message, ...(err.command !== undefined && { command: err.command }), changes: [] }, null, 2))
  else {
    const t = createTerm({ isTTY: Boolean(process.stderr.isTTY) })
    console.error(finding(t, { severity: 'error', source: 'pyreon upgrade', message }, { indent: 0, width: t.width }).join('\n'))
    if (err.command !== undefined) console.error(`\n    ${err.command}`)
  }

  return 1
}

/** A codemod is due in a file when the package of the file comes from a version before it, or names none: `from` is the lowest. */
function dueIn(parts: readonly Part[], from: string): IsDue {
  const starts = new Map(parts.flatMap(({ nested, from: start }) => (nested ? [...nested.files, ...nested.skipped.map(({ path }) => path)] : []).map((path) => [path, start])))

  return (codemod, path) => compareReleases((starts.has(path) ? starts.get(path) : parts[0]!.from) ?? from, codemod.introducedIn) < 0
}

function otherPackages(cwd: string, { nested }: Workspace, target: string): OtherPackages {
  const paths = (packages: readonly NestedPackage[]): string[] => packages.map(({ folder }) => `${folder}/package.json`)
  const lowest = new Map(nested.map((p) => [p, lowestDeclared(collectDeclared(p.manifest), join(cwd, p.folder))]))
  const hasNone = nested.filter((p) => {
    if (lowest.get(p) !== null) return false
    const ranges = Object.values(collectDeclared(p.manifest))

    return ranges.length > 0 ? ranges.some((range) => isCatalog(range) || rangeStart(range) !== null) : usesPyreon(cwd, p)
  })

  return {
    notRaised: paths(nested.filter((p) => lowest.get(p) !== null && compareVersions(lowest.get(p)!, target) < 0)),
    noVersion: paths(hasNone),
  }
}

/** The dependencies of all packages by the name the report gives them, with their range. What stands in a catalog is one for all. */
const labelled = (parts: readonly Part[]): [label: string, range: string, part: Part, name: string][] =>
  parts.flatMap((part) =>
    Object.entries(part.ranges).map(([name, range]): [string, string, Part, string] => [
      part.folder === '' || (isCatalog(part.declared[name]!) && !isCatalog(range)) ? name : `${part.folder}: ${name}`,
      range,
      part,
      name,
    ]),
  )

/** The dependencies whose range stays, such as `latest`, and that are installed in an older version: the install has to raise them. */
const behindInstall = (cwd: string, parts: readonly Part[], target: string): Record<string, string> =>
  Object.fromEntries(
    labelled(parts).filter(([, range, { folder }, name]) => {
      const version = followsInstall(range) ? installedVersion(join(cwd, folder), name) : null

      return version !== null && compareVersions(version, target) < 0
    }),
  )

/** Those whose range names no version. `workspace:` is a package of this repository. */
const withoutVersion = (cwd: string, parts: readonly Part[]): Record<string, string> =>
  Object.fromEntries(labelled(parts).filter(([, range, { folder }, name]) => !range.startsWith('workspace:') && startsOf({ [name]: range }, join(cwd, folder)).length === 0))

/** The versions of this package are in a catalog above, and that belongs to all packages of the workspace. */
const catalogAbove = (cwd: string, pkg: Record<string, unknown> | null): string | undefined => (usesCatalog(pkg) ? rootWithCatalog(cwd) : undefined)

/**
 * `pyreon upgrade` entry. Returns an exit code:
 * 0 done; 1 not finished: nothing could be done here, a file could not be written, or packages below this folder still need a
 * run; 2 done, and the codemods left something to do by hand.
 */
export function upgrade(options: UpgradeOptions = {}): number {
  try {
    return run(options)
  } catch (err) {
    if (err instanceof UpgradeStopped) return reportStopped(err, options.json === true)
    throw err
  }
}

function run(options: UpgradeOptions): number {
  const cwd = options.cwd ?? process.cwd()
  const c = colorEnabled
  const pkg = readJson(join(cwd, 'package.json'))
  const installed = scanInstalledPyreon(cwd)
  const catalogs = catalogsOf(cwd)
  const workspace = readWorkspace(cwd)
  const parts = partsOf(cwd, pkg, workspace, catalogs)

  const starts = parts.flatMap(({ folder, ranges }) => startsOf(ranges, join(cwd, folder)))
  const target = resolveTarget([...starts, ...installed.map((p) => p.version)], options.to)

  const from = starts.length === 0 ? null : starts.reduce((min, v) => (compareVersions(v, min) < 0 ? v : min))
  // Without a version here and without `--to`, what is installed may be the old version of the packages below.
  const goal = options.to === undefined && from === null ? newestKnown(target ?? cliPkg.version) : (target ?? cliPkg.version)
  const command = upgradeCommand({ target: goal, exact: options.exact })
  const above = catalogs || (options.to !== undefined && target === null) ? undefined : catalogAbove(cwd, pkg)
  if (above !== undefined) return raisedAbove(relative(cwd, above), catalogsOf(above)!, command, options.json === true)
  const members = parts.flatMap(({ nested }) => nested ?? [])
  const together = withMembers(workspace, members)
  const others = otherPackages(cwd, together, goal)
  const hasSome = others.notRaised.length + others.noVersion.length + Object.keys(rangesIn(pkg, ['dependencies', 'devDependencies', ...OTHER_FIELDS])).length > 0
  if (!target && (options.to !== undefined || !hasSome)) {
    printNoTarget(options)

    return 1
  }
  if (!target || from === null) return nothingToCompare(pkg, others, goal, command, options.json === true)

  const changes = changesOf(parts, catalogs, target, options.exact ?? false)
  const selected = selectCodemods(from, target)
  const isDue = dueIn(parts, from)
  const codemods = runCodemods(cwd, selected, { isWritten: options.write, workspace: together, command, isDue })
  const unread = selected.length > 0 ? unreadCode(together, selected, isDue) : []
  // A caret that goes or comes is a change too, so the versions count and not `changes`.
  const why = selected.length === 0 && compareReleases(from, target) >= 0 ? whyNoCodemod(target, options) : undefined
  // 1 says that the command has to run again, here or in another folder; that comes before what is left to the author.
  const exitCode = others.notRaised.length > 0 ? 1 : codemods.some((r) => r.byHand.length > 0) ? 2 : 0
  const behind = behindInstall(cwd, parts, target)
  const notCompared = withoutVersion(cwd, parts)
  // Each package by its own version, so a change can be due in one of them and not in another.
  const packages = catalogs && parts.filter((part) => part.nested !== null || usesAny(cwd, part, workspace.own)).map((part) => ({ file: pathIn(part.folder, 'package.json'), from: part.from ?? from }))
  const notWritten = options.write ? writeAll(cwd, codemods, changes) : undefined
  if (notWritten !== undefined) return reportNotWritten(notWritten, codemods, options.json === true)

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          target,
          write: !!options.write,
          ...(packages && { packages }),
          changes,
          codemods: codemods.map(codemodJson),
          skipped: unread,
          ...others,
          toUpdate: Object.keys(behind),
          notCompared: Object.keys(notCompared),
          ...why,
        },
        null,
        2,
      ),
    )

    return exitCode
  }

  const skew = detectSkew(installed)

  printStarts(packages, codemods, target)
  printCodemods(codemods, unread, `${from} and ${target}`, options.write === true)
  printOthers(others, target, command)
  printBehind(behind, target)
  printNotCompared(notCompared)

  if (changes.length === 0) {
    const ok = c ? green('✓') : '✓'
    const where = catalogs ? 'the packages of this workspace and in the catalogs they use' : 'this package.json'
    if (Object.keys(behind).length === 0) console.log(`\n  ${ok} Every @pyreon/* version in ${where} is already on ${target}.`)
    printWhy(why)
    if (skew.hasSkew) {
      console.log(
        muted(
          `    (node_modules still shows ${skew.versions.length} installed versions — run \`${detectPackageManager(cwd).afterUpgrade}\` to apply.)`,
        ),
      )
    }
    console.log('')

    return exitCode
  }

  printPlan(changes, target)

  if (!options.write) {
    console.log(muted('  Dry run. Re-run with --write to apply, then install:'))
    // Not `&&`: files left to migrate by hand make the first command exit with 2, and the install is still due.
    console.log(muted(`    ${command}`))
    printInstall(cwd)
    printWhy(why)
    console.log('')

    return exitCode
  }

  const ok = c ? green('✓') : '✓'
  // An install in between would take away the old types that the codemods for the other packages read.
  const first = others.notRaised.length > 0 ? 'Run the command above in the other packages first, then your install:' : 'Now run your install to apply:'
  console.log(`  ${ok} Wrote ${[...new Set(changes.map(({ file }) => file))].join(', ')}. ${first}`)
  printInstall(cwd)
  printWhy(why)
  console.log('')

  return exitCode
}
