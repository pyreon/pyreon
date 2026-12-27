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
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTerm, finding, term } from '@pyreon/ansi'
import cliPkg from '../package.json' with { type: 'json' }
import { type AnyCodemod, type CodemodResult, newestChange, runCodemods, selectCodemods, unreadCode } from './codemods'
import { UpgradeStopped } from './codemods/stop'
import { detectSkew, scanInstalledPyreon } from './info'
import { type NestedPackage, readWorkspace, usesPyreon, type Workspace } from './nested-packages'
import { detectPackageManager } from './package-manager'
import { installedVersion } from './project-version'
import { followsInstall, rangeStart } from './range-start'
import { RAISED_ALREADY, upgradeCommand } from './upgrade-command'
import { collectDeclared, computeUpgradePlan, isCatalog, lowestDeclared, OTHER_FIELDS, rangesIn, readJson, resolveTarget, rewriteDeps, startsOf, type UpgradeChange } from './upgrade-plan'
import {
  codemodJson,
  heading,
  muted,
  nothingToCompare,
  type OtherPackages,
  printBehind,
  printCodemods,
  printInstall,
  printNoTarget,
  printOthers,
  printPlan,
  printWhy,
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

/**
 * The sources first and the versions last: codemods run between the declared version and the target, so when a file cannot be
 * written the next run still does the rest. Gives the reason when that happened.
 */
function writeAll(cwd: string, results: readonly CodemodResult[], pkg: Record<string, unknown> | null, changes: UpgradeChange[]): string | undefined {
  try {
    for (const r of results) for (const f of r.files) writeFileSync(join(cwd, f.path), f.next)
    if (pkg && changes.length > 0) writeFileSync(join(cwd, 'package.json'), `${JSON.stringify(rewriteDeps(pkg, changes), null, 2)}\n`)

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

/** What the codemods found, or `undefined` when one of them cannot do its work in this project: that is printed, and nothing is written. */
function runOrStop(cwd: string, workspace: Workspace, selected: readonly AnyCodemod[], options: UpgradeOptions, command: string): CodemodResult[] | undefined {
  try {
    return runCodemods(cwd, selected, options.write, workspace, command)
  } catch (err) {
    if (!(err instanceof UpgradeStopped)) throw err
    const message = err.message.replace(/^\[Pyreon\] /, '')
    if (options.json) console.log(JSON.stringify({ ok: false, reason: 'stopped', message, ...(err.command !== undefined && { command: err.command }), changes: [] }, null, 2))
    else {
      const t = createTerm({ isTTY: Boolean(process.stderr.isTTY) })
      console.error(finding(t, { severity: 'error', source: 'pyreon upgrade', message }, { indent: 0, width: t.width }).join('\n'))
      if (err.command !== undefined) console.error(`\n    ${err.command}`)
    }

    return undefined
  }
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

/** The dependencies whose range stays, such as `latest`, and that are installed in an older version: the install has to raise them. */
const behindInstall = (declared: Record<string, string>, cwd: string, target: string): string[] =>
  Object.keys(declared).filter((name) => {
    const version = followsInstall(declared[name]!) ? installedVersion(cwd, name) : null

    return version !== null && compareVersions(version, target) < 0
  })

/**
 * `pyreon upgrade` entry. Returns an exit code:
 * 0 done; 1 not finished: nothing could be done here, a file could not be written, or packages below this folder still need a
 * run; 2 done, and the codemods left something to do by hand.
 */
export function upgrade(options: UpgradeOptions = {}): number {
  const cwd = options.cwd ?? process.cwd()
  const c = colorEnabled
  const pkg = readJson(join(cwd, 'package.json'))
  const declared = collectDeclared(pkg)
  const installed = scanInstalledPyreon(cwd)

  const candidateVersions = [
    ...startsOf(declared, cwd),
    ...installed.map((p) => p.version),
  ]
  const target = resolveTarget(candidateVersions, options.to)

  const from = lowestDeclared(declared, cwd)
  // Without a version here and without `--to`, what is installed may be the old version of the packages below.
  const goal = options.to === undefined && from === null ? newestKnown(target ?? cliPkg.version) : (target ?? cliPkg.version)
  const command = upgradeCommand({ target: goal, exact: options.exact })
  const workspace = readWorkspace(cwd)
  const others = otherPackages(cwd, workspace, goal)
  const hasSome = others.notRaised.length + others.noVersion.length + Object.keys(rangesIn(pkg, ['dependencies', 'devDependencies', ...OTHER_FIELDS])).length > 0
  if (!target && (options.to !== undefined || !hasSome)) {
    printNoTarget(options)

    return 1
  }
  if (!target || from === null) return nothingToCompare(pkg, others, goal, command, options.json === true)

  const changes = computeUpgradePlan(declared, target, options.exact ?? false)
  const selected = selectCodemods(from, target)
  const codemods = runOrStop(cwd, workspace, selected, options, command)
  if (codemods === undefined) return 1
  const unread = selected.length > 0 ? unreadCode(workspace, selected) : []
  // A caret that goes or comes is a change too, so the versions count and not `changes`.
  const why = selected.length === 0 && compareReleases(from, target) >= 0 ? whyNoCodemod(target, options) : undefined
  // 1 says that the command has to run again, here or in another folder; that comes before what is left to the author.
  const exitCode = others.notRaised.length > 0 ? 1 : codemods.some((r) => r.byHand.length > 0) ? 2 : 0
  const behind = behindInstall(declared, cwd, target)
  // `workspace:` is a package of this repository.
  const notCompared = Object.keys(declared).filter((name) => !declared[name]!.startsWith('workspace:') && startsOf({ [name]: declared[name]! }, cwd).length === 0)
  const notWritten = options.write ? writeAll(cwd, codemods, pkg, changes) : undefined
  if (notWritten !== undefined) return reportNotWritten(notWritten, codemods, options.json === true)

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          target,
          write: !!options.write,
          changes,
          codemods: codemods.map(codemodJson),
          skipped: unread,
          ...others,
          toUpdate: behind,
          notCompared,
          ...why,
        },
        null,
        2,
      ),
    )

    return exitCode
  }

  const skew = detectSkew(installed)

  printCodemods(codemods, unread, `${from} and ${target}`, options.write === true)
  printOthers(others, target, command)
  printBehind(behind, declared, target)
  if (notCompared.length > 0) console.log(`\n  ${heading('not compared')}, because the range names no version: ${notCompared.map((name) => `${name} (\`${declared[name]}\`)`).join(', ')}`)

  if (changes.length === 0) {
    const ok = c ? green('✓') : '✓'
    if (behind.length === 0) console.log(`\n  ${ok} Every @pyreon/* version in this package.json is already on ${target}.`)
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

  if (pkg) {
    const ok = c ? green('✓') : '✓'
    // An install in between would take away the old types that the codemods for the other packages read.
    const first = others.notRaised.length > 0 ? 'Run the command above in the other packages first, then your install:' : 'Now run your install to apply:'
    console.log(`  ${ok} Wrote package.json. ${first}`)
    printInstall(cwd)
    printWhy(why)
    console.log('')
  }

  return exitCode
}
