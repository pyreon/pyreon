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
 * Dry-run by default (prints the plan); `--write` applies. The pure core
 * (`resolveTarget` / `computeUpgradePlan` / `rewriteDeps`) is exported +
 * fixture-tested; `upgrade()` handles flags + rendering + the file write.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTerm, finding, nameSkipped, term } from '@pyreon/ansi'
import cliPkg from '../package.json' with { type: 'json' }
import { type AnyCodemod, type CodemodResult, newestChange, runCodemods, selectCodemods, unreadCode } from './codemods'
import { UpgradeStopped } from './codemods/stop'
import { detectSkew, scanInstalledPyreon } from './info'
import { type NestedPackage, readWorkspace, usesPyreon, type Workspace } from './nested-packages'
import { detectPackageManager } from './package-manager'
import { installedVersion } from './project-version'
import { followsInstall, rangeStart } from './range-start'
import { RAISED_ALREADY, upgradeCommand } from './upgrade-command'
import { compareReleases, compareVersions } from '@pyreon/version-order'

const { bold, gray, info: cyan, ok: green } = term
const colorEnabled = term.color

export interface UpgradeChange {
  name: string
  /** Current declared range, e.g. `^0.30.0`. */
  from: string
  /** New declared range in the form of `from`, e.g. `^0.37.0`; `0.37.0` with --exact. */
  to: string
}

const VERSION_RE = /^\d+\.\d+\.\d+(?:[-+].*)?$/

/** Strip a leading range operator (`^`/`~`/`>=`/`=`) to bare `x.y.z`. */
export function cleanVersion(range: string): string | null {
  // A forward scan, not `/\d+\.\d+\.\d+(?:[-+][\w.]+)?/`: an unanchored regex retries
  // from every digit, which is quadratic on a long run of digits. Same result: the
  // first `x.y.z` and its `-pre`/`+build` suffix.
  const isDigit = (c: number) => c >= 48 && c <= 57
  const isWord = (c: number) =>
    isDigit(c) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 46
  // `0.61.0-next-20261124` is one version: a prerelease can have a dash of its own.
  const isInSuffix = (c: number) => isWord(c) || c === 45
  const digitsEnd = (i: number) => {
    while (i < range.length && isDigit(range.charCodeAt(i))) i++
    return i
  }
  for (let start = 0; start < range.length; start++) {
    if (!isDigit(range.charCodeAt(start)) || (start > 0 && isDigit(range.charCodeAt(start - 1)))) continue
    let i = digitsEnd(start)
    let ok = true
    for (let part = 0; part < 2 && ok; part++) {
      if (range.charCodeAt(i) !== 46 || !isDigit(range.charCodeAt(i + 1))) ok = false
      else i = digitsEnd(i + 1)
    }
    if (!ok) continue
    const sep = range.charCodeAt(i)
    if ((sep === 45 || sep === 43) && i + 1 < range.length && isWord(range.charCodeAt(i + 1))) {
      i++
      while (i < range.length && isInSuffix(range.charCodeAt(i))) i++
    }

    return range.slice(start, i)
  }

  return null
}

/**
 * Resolve the alignment target. Explicit `--to` wins (must be a bare version);
 * otherwise the HIGHEST version seen across declared ranges + installed
 * packages (align laggards up). Returns null when nothing is resolvable.
 */
export function resolveTarget(versions: string[], explicit?: string): string | null {
  if (explicit) {
    const cleaned = cleanVersion(explicit)
    return cleaned && VERSION_RE.test(cleaned) ? cleaned : null
  }
  const cleaned = versions.map(cleanVersion).filter((v): v is string => v !== null)
  if (cleaned.length === 0) return null

  return cleaned.reduce((max, v) => (compareVersions(v, max) > 0 ? v : max))
}

/** A pin: one whole version, as in `0.59.1`, `=0.59.1` or `v0.59.1`. */
const PIN = /^[=v\s]*\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/

/** `target` in the form `range` has: a pin stays a pin and `~` stays `~`. Every other range becomes `^`. */
function inFormOf(range: string, target: string): string {
  const text = range.trim()
  if (PIN.test(text)) return target

  return `${text.startsWith('~') ? '~' : '^'}${target}`
}

/**
 * Compute which declared `@pyreon/*` deps need rewriting to reach `target`.
 * Skips deps already at the target; each keeps its form, unless `exact` pins them all.
 */
export function computeUpgradePlan(
  declared: Record<string, string>,
  target: string,
  exact: boolean,
): UpgradeChange[] {
  const changes: UpgradeChange[] = []
  for (const [name, range] of Object.entries(declared)) {
    if (!name.startsWith('@pyreon/')) continue
    // Leave non-version specifiers (workspace:, link:, file:, git, npm:alias) alone, and what takes any version (`latest`, `*`).
    if (rangeStart(range) === null || followsInstall(range)) continue
    const want = exact ? target : inFormOf(range, target)
    if (range === want) continue
    changes.push({ name, from: range, to: want })
  }

  return changes.sort((a, b) => a.name.localeCompare(b.name))
}

/** Apply changes to a parsed package.json object (deps + devDeps). Returns a new object. */
export function rewriteDeps(
  pkg: Record<string, unknown>,
  changes: UpgradeChange[],
): Record<string, unknown> {
  const byName = new Map(changes.map((c) => [c.name, c.to]))
  const next = { ...pkg }
  for (const field of ['dependencies', 'devDependencies'] as const) {
    const deps = pkg[field]
    if (!deps || typeof deps !== 'object') continue
    const updated: Record<string, unknown> = {}
    for (const [name, range] of Object.entries(deps as Record<string, unknown>)) {
      updated[name] = byName.get(name) ?? range
    }
    next[field] = updated
  }

  return next
}

function readJson(path: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
  } catch {
    return null
  }
}

/** The `@pyreon/*` ranges in these fields of a `package.json`. */
function rangesIn(pkg: Record<string, unknown> | null, fields: readonly string[]): Record<string, string> {
  const declared: Record<string, string> = {}
  for (const field of fields) {
    const deps = pkg?.[field]
    if (deps && typeof deps === 'object') {
      for (const [name, range] of Object.entries(deps as Record<string, unknown>)) {
        if (name.startsWith('@pyreon/') && typeof range === 'string') declared[name] = range
      }
    }
  }

  return declared
}

/** Those the command raises. */
const collectDeclared = (pkg: Record<string, unknown> | null): Record<string, string> => rangesIn(pkg, ['dependencies', 'devDependencies'])

export interface UpgradeOptions {
  cwd?: string
  // Explicit `| undefined` — assigned from `getFlagValue` under exactOptionalPropertyTypes.
  to?: string | undefined
  exact?: boolean
  write?: boolean
  json?: boolean
}

/** The version each `@pyreon/*` dependency of the package in `folder` is on at least; without those that name none. */
function startsOf(declared: Record<string, string>, folder?: string): string[] {
  return Object.entries(declared).flatMap(([name, range]) => {
    const start = rangeStart(range)

    return (start === 'installed' ? folder !== undefined && installedVersion(folder, name) : start) || []
  })
}

/** The lowest declared `@pyreon/*` version — where the upgrade starts from. `folder` is where to look for the version of `latest`. */
export function lowestDeclared(declared: Record<string, string>, folder?: string): string | null {
  const vs = startsOf(declared, folder)
  if (vs.length === 0) return null
  return vs.reduce((min, v) => (compareVersions(v, min) < 0 ? v : min))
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

const muted = (text: string): string => (colorEnabled ? gray(text) : text)
const heading = (text: string): string => (colorEnabled ? bold(text) : text)

const codemodJson = (r: CodemodResult) => ({
  id: r.id,
  files: r.files.map((f) => f.path),
  byHand: r.byHand,
  ...(r.note !== undefined && { note: r.note }),
})

/** The places the codemods leave to the author, `file:line` first so that a terminal can open it. */
function printByHand(results: readonly CodemodResult[], state: 'dry run' | 'written' | 'not written'): void {
  const places = results.flatMap((r) => r.byHand.map((place) => ({ ...place, id: r.id })))
  if (places.length === 0) return
  const these = places.length === 1 ? 'this place' : `these ${places.length} places`
  console.log(`\n  ${heading('by hand')}: the codemods leave ${these} to you:`)
  for (const p of places) console.log(`    ${p.path}:${p.line}: ${p.message} ${muted(`(${p.id})`)}`)
  const why = {
    'dry run': 'once --write has raised the versions, `pyreon upgrade` does not print it again',
    written: 'from the new versions on, `pyreon upgrade` does not print it again',
    'not written': 'some files are changed already, so the next `pyreon upgrade` does not find all of these places again',
  }
  console.log(muted(`    Keep this list: ${why[state]}.`))
}

/** What to know about a codemod as a whole. */
function printNotes(results: readonly CodemodResult[]): void {
  for (const r of results) if (r.note !== undefined) console.log(`\n  ${heading('note')} (${r.id}): ${r.note}`)
}

/** Code that no codemod read, so nothing above says anything about it. */
function printUnread(unread: readonly string[]): void {
  if (unread.length === 0) return
  console.log(`\n  The codemods did not read ${nameSkipped(unread)}.`)
  console.log(muted('    The folder name says build output, or git ignores it.'))
  console.log(muted('    If it is your own code, migrate it by hand: https://pyreon.dev/docs/cli#upgrade-codemods'))
}

/** Everything about the codemods: what they change, what they leave, and what they did not read. */
function printCodemods(results: readonly CodemodResult[], unread: readonly string[], versions: string, isWritten: boolean): void {
  const changing = results.filter((r) => r.files.length > 0)
  if (changing.length > 0) {
    console.log(`\n  ${heading('codemods')} for the breaking changes between ${versions}:`)
    for (const r of changing) {
      console.log(`    ${colorEnabled ? cyan(r.id) : r.id}`)
      for (const f of r.files) console.log(muted(`      ${f.path}`))
    }
    if (!isWritten) console.log(muted('    (dry run — re-run with --write to apply)'))
  }
  printByHand(results, isWritten ? 'written' : 'dry run')
  printNotes(results)
  printUnread(unread)
  if (results.length === 0) return
  console.log(muted('\n  This covers what a codemod can see in one file, not every use of a changed name. After the install, run your type'))
  console.log(muted('  checker, and read the upgrade guide for the rest: https://pyreon.dev/docs/upgrading-to-v1'))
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

interface Why {
  note: string
  command: string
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

function printWhy(why: Why | undefined): void {
  if (why === undefined) return
  console.log(muted(`    ${why.note}`))
  console.log(muted(`    ${why.command}`))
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

function printNoTarget(options: UpgradeOptions): void {
  if (options.json) {
    console.log(JSON.stringify({ ok: false, reason: 'no-target', changes: [] }, null, 2))
  } else {
    console.error(
      options.to
        ? `  ! --to "${options.to}" is not a valid version (expected x.y.z)`
        : '  ! No @pyreon/* dependencies found to align — nothing to upgrade.',
    )
  }
}

function printPlan(changes: readonly UpgradeChange[], target: string): void {
  console.log(`\n  ${heading('pyreon upgrade')} → align ${changes.length} package(s) to ${colorEnabled ? cyan(target) : target}`)
  console.log('')
  const widest = Math.max(...changes.map((ch) => ch.name.length))
  for (const ch of changes) {
    const arrow = colorEnabled ? gray('→') : '→'
    console.log(`    ${ch.name.padEnd(widest)}  ${muted(ch.from)} ${arrow} ${colorEnabled ? green(ch.to) : ch.to}`)
  }
  console.log('')
}

/** A file could not be written. The files before it are changed, so this is the only run that finds all places left to the author. */
function reportNotWritten(reason: string, results: readonly CodemodResult[], isJson: boolean): number {
  const message = `${reason}. The versions are not raised, so once the file can be written the same command does the rest.`
  if (isJson) console.log(JSON.stringify({ ok: false, reason: 'not-written', message, changes: [], codemods: results.map(codemodJson) }, null, 2))
  else {
    printByHand(results, 'not written')
    printNotes(results)
    console.error(`\n  ! ${message}`)
  }

  return 1
}

/** The packages below the folder that this run does not touch, by the path of their `package.json`. */
interface OtherPackages {
  /** They declare a version below the target. */
  notRaised: string[]
  /** They use `@pyreon/*`, but declare no version: it is in a `catalog:`, or only another package has it. */
  noVersion: string[]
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

const isCatalog = (range: string): boolean => range.startsWith('catalog:')

const WITHOUT_VERSION =
  'Write the version you have now into it (`"@pyreon/core": "^0.59.0"`), run the command in its folder, then put your own spelling back and raise the version where it is kept.'

function printOthers({ notRaised, noVersion }: OtherPackages, target: string, command: string): void {
  if (notRaised.length > 0) {
    console.log(`\n  ${heading('not raised')}: this command works on the package of one folder, its versions and its code. ${notRaised.length === 1 ? 'This one still has' : 'These still have'} @pyreon/* versions below ${target}:`)
    for (const path of notRaised) console.log(`    ${path}`)
    console.log(muted('    Run this in each of these folders too, then install:'))
    console.log(muted(`    ${command}`))
  }
  if (noVersion.length > 0) {
    console.log(`\n  ${heading('not read')}: the package.json of ${noVersion.length === 1 ? 'this package' : 'these packages'} has no @pyreon/* version to start from (a \`catalog:\`, a \`latest\` that is not installed, or none at all):`)
    for (const path of noVersion) console.log(`    ${path}`)
    console.log(muted(`    ${WITHOUT_VERSION}`))
  }
}

/** Why there is no version to start from: what this `package.json` has instead. */
function whatIsThere(pkg: Record<string, unknown> | null): string {
  const declared = Object.entries(collectDeclared(pkg))
  const others = Object.keys(rangesIn(pkg, OTHER_FIELDS))
  const listOf = (names: readonly string[]): string => `${names.slice(0, 5).join(', ')}${names.length > 5 ? ` and ${names.length - 5} more` : ''}`
  if (declared.length > 0) {
    const isInstallMissing = declared.some(([, range]) => rangeStart(range) === 'installed')

    return `The @pyreon/* dependencies in this package.json have no version to start from: ${listOf(declared.map(([name, range]) => `${name} (\`${range}\`)`))}.${isInstallMissing ? ' Install the project first: for such a range, the installed version counts.' : ''}`
  }
  if (others.length > 0) {
    return `This package.json has @pyreon/* only in peerDependencies or optionalDependencies (${listOf(others)}), and this command raises dependencies and devDependencies. To run it here, add the version you have now to devDependencies.`
  }

  return 'No @pyreon/* dependencies found in this package.json.'
}

const OTHER_FIELDS = ['peerDependencies', 'optionalDependencies'] as const

/** There is no version here to compare, so nothing can be said about it: neither what to raise, nor that all is well. */
function nothingToCompare(pkg: Record<string, unknown> | null, others: OtherPackages, target: string, command: string, isJson: boolean): number {
  const message = `${whatIsThere(pkg)} Nothing was changed.`
  if (isJson) console.log(JSON.stringify({ ok: false, reason: 'no-version', message, target, changes: [], ...others, command }, null, 2))
  else {
    console.error(`  ! ${message}`)
    if (Object.values(collectDeclared(pkg)).some(isCatalog)) console.error(muted(`    ${WITHOUT_VERSION}`))
    printOthers(others, target, command)
  }

  return 1
}

/** The dependencies whose range stays, such as `latest`, and that are installed in an older version: the install has to raise them. */
const behindInstall = (declared: Record<string, string>, cwd: string, target: string): string[] =>
  Object.keys(declared).filter((name) => {
    const version = followsInstall(declared[name]!) ? installedVersion(cwd, name) : null

    return version !== null && compareVersions(version, target) < 0
  })

function printBehind(names: readonly string[], declared: Record<string, string>, target: string): void {
  if (names.length === 0) return
  const list = names.map((name) => `${name} (\`${declared[name]}\`)`).join(', ')
  console.log(`\n  ${heading('update these')}: ${list}. The range stays in package.json, so your package manager has to raise the version to ${target}, for example with \`bun update\`.`)
}

function printInstall(cwd: string): void {
  const { afterUpgrade, note } = detectPackageManager(cwd)
  console.log(muted(`    ${afterUpgrade}`))
  if (note !== undefined) console.log(muted(`    ${note}`))
}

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
