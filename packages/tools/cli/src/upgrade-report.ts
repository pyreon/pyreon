/** What `pyreon upgrade` prints. */
import { join } from 'node:path'
import { nameSkipped, term } from '@pyreon/ansi'
import type { Catalogs } from './catalogs'
import type { CodemodResult } from './codemods'
import { detectPackageManager } from './package-manager'
import { rangeStart } from './range-start'
import type { UpgradeOptions } from './upgrade'
import { collectDeclared, isCatalog, OTHER_FIELDS, type PlacedChange, rangesIn } from './upgrade-plan'

const { bold, gray, info: cyan, ok: green } = term
const colorEnabled = term.color

export const muted = (text: string): string => (colorEnabled ? gray(text) : text)
export const heading = (text: string): string => (colorEnabled ? bold(text) : text)

export const codemodJson = (r: CodemodResult) => ({
  id: r.id,
  files: r.files.map((f) => f.path),
  byHand: r.byHand,
  ...(r.note !== undefined && { note: r.note }),
})

/** The places the codemods leave to the author, `file:line` first so that a terminal can open it. */
export function printByHand(results: readonly CodemodResult[], state: 'dry run' | 'written' | 'not written'): void {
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
export function printNotes(results: readonly CodemodResult[]): void {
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
export function printCodemods(results: readonly CodemodResult[], unread: readonly string[], versions: string, isWritten: boolean): void {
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

export interface Why {
  note: string
  command: string
}

export function printWhy(why: Why | undefined): void {
  if (why === undefined) return
  console.log(muted(`    ${why.note}`))
  console.log(muted(`    ${why.command}`))
}

export function printNoTarget(options: UpgradeOptions): void {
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

/** Where a change is written: `package.json`, or a catalog in it. */
const placeOf = ({ file, catalog }: PlacedChange): string => (catalog === undefined ? file : `${file}, ${catalog === 'default' ? 'catalog' : `catalog \`${catalog}\``}`)

/** The packages of a workspace by the version their codemods start from: a place can be due in one of them and not in another. */
export function printStarts(packages: readonly { file: string; from: string }[] | undefined, codemods: readonly CodemodResult[], target: string): void {
  if (packages === undefined || codemods.length === 0) return
  const byVersion = new Map<string, string[]>()
  for (const { file, from } of packages) byVersion.set(from, [...(byVersion.get(from) ?? []), file])
  const all = `\n  ${heading('packages')}: this run takes the ${packages.length} packages of the workspace that use @pyreon/* to ${target}.`
  if (byVersion.size === 1) return console.log(`${all} The codemods start from ${packages[0]!.from} in all of them.`)
  console.log(`${all} The codemods start from the version each one is on:`)
  for (const [from, files] of byVersion) {
    console.log(`    ${from}`)
    for (const file of files) console.log(muted(`      ${file}`))
  }
}

export function printPlan(changes: readonly PlacedChange[], target: string): void {
  console.log(`\n  ${heading('pyreon upgrade')} → align ${changes.length} package(s) to ${colorEnabled ? cyan(target) : target}`)
  console.log('')
  const widest = Math.max(...changes.map((ch) => ch.name.length))
  const isOnePlace = changes.every((ch) => placeOf(ch) === 'package.json')
  let place = ''
  for (const ch of changes) {
    if (!isOnePlace && placeOf(ch) !== place) {
      place = placeOf(ch)
      console.log(`    ${place}`)
    }
    const arrow = colorEnabled ? gray('→') : '→'
    console.log(`    ${isOnePlace ? '' : '  '}${ch.name.padEnd(widest)}  ${muted(ch.from)} ${arrow} ${colorEnabled ? green(ch.to) : ch.to}`)
  }
  console.log('')
}

/** A file could not be written. The files before it are changed, so this is the only run that finds all places left to the author. */
export function reportNotWritten(reason: string, results: readonly CodemodResult[], isJson: boolean): number {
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
export interface OtherPackages {
  /** They declare a version below the target. */
  notRaised: string[]
  /** They use `@pyreon/*`, but declare no version: it is in a `catalog:`, or only another package has it. */
  noVersion: string[]
}

const WITHOUT_VERSION =
  'Write the version you have now into it (`"@pyreon/core": "^0.59.0"`), run the command in its folder, then put your own spelling back and raise the version where it is kept.'

export function printOthers({ notRaised, noVersion }: OtherPackages, target: string, command: string): void {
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

/** The versions of this package are in a catalog of the workspace: one package alone cannot be raised. */
export function raisedAbove(root: string, { all }: Catalogs, command: string, isJson: boolean): number {
  const files = [...new Set(all.map(({ file }) => join(root, file)))].join(' and ')
  const message = `The @pyreon/* versions of this package are in a catalog, in ${files}, and that is one for all packages of the workspace. Run the command there: it raises the catalog and migrates the code of every package that uses it. Nothing was changed.`
  const there = `cd ${root} && ${command}`
  if (isJson) console.log(JSON.stringify({ ok: false, reason: 'no-version', message, changes: [], command: there }, null, 2))
  else {
    console.error(`  ! ${message}`)
    console.error(`\n    ${there}`)
  }

  return 1
}

/** There is no version here to compare, so nothing can be said about it: neither what to raise, nor that all is well. */
export function nothingToCompare(pkg: Record<string, unknown> | null, others: OtherPackages, target: string, command: string, isJson: boolean): number {
  const message = `${whatIsThere(pkg)} Nothing was changed.`
  if (isJson) console.log(JSON.stringify({ ok: false, reason: 'no-version', message, target, changes: [], ...others, command }, null, 2))
  else {
    console.error(`  ! ${message}`)
    if (Object.values(collectDeclared(pkg)).some(isCatalog)) console.error(muted(`    ${WITHOUT_VERSION}`))
    printOthers(others, target, command)
  }

  return 1
}

const withRange = (ranges: Record<string, string>): string => Object.entries(ranges).map(([name, range]) => `${name} (\`${range}\`)`).join(', ')

export function printNotCompared(ranges: Record<string, string>): void {
  if (Object.keys(ranges).length > 0) console.log(`\n  ${heading('not compared')}, because the range names no version: ${withRange(ranges)}`)
}

export function printBehind(ranges: Record<string, string>, target: string): void {
  const list = withRange(ranges)
  if (list === '') return
  console.log(`\n  ${heading('update these')}: ${list}. The range stays in package.json, so your package manager has to raise the version to ${target}, for example with \`bun update\`.`)
}

export function printInstall(cwd: string): void {
  const { afterUpgrade, note } = detectPackageManager(cwd)
  console.log(muted(`    ${afterUpgrade}`))
  if (note !== undefined) console.log(muted(`    ${note}`))
}
