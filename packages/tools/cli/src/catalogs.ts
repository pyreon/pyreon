/**
 * The version catalogs of a workspace: `"@pyreon/core": "catalog:"` in a `package.json` names no version, the root has it.
 * Bun keeps them in its `package.json` (`workspaces.catalog`, `workspaces.catalogs`, or both at the top level), pnpm in
 * `pnpm-workspace.yaml` (`catalog`, `catalogs`).
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { UpgradeStopped } from './codemods/stop'
import { globMatchesDir, workspaceGlobsFromPackageJson, workspaceGlobsFromPnpmYaml } from './doctor/utils/workspace-roots'
import type { NestedPackage } from './nested-packages'
import { rangeStart } from './range-start'
import { catalogOf, lowestDeclared, type PlacedChange, readJson, usesCatalog } from './upgrade-plan'
import { upwards } from './upwards'

const PNPM = 'pnpm-workspace.yaml'

export interface Catalog {
  /** Where it is written, from the root: `package.json` or `pnpm-workspace.yaml`. */
  file: string
  /** `default` for the one that `catalog:` names. */
  name: string
  /** All of its entries, by package. */
  ranges: Record<string, string>
}

export interface Catalogs {
  all: Catalog[]
  /** Whether a package below the root belongs to the workspace. */
  isMember: (pkg: NestedPackage) => boolean
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const textsOf = (value: unknown): Record<string, string> =>
  isRecord(value) ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string')) : {}

/** The two places of Bun: the object itself, and `workspaces` in it. */
const placesIn = (pkg: Record<string, unknown>): Record<string, unknown>[] => [pkg, pkg.workspaces].filter(isRecord)

function inPackageJson(pkg: Record<string, unknown>): Catalog[] {
  return placesIn(pkg).flatMap(({ catalog, catalogs }) => [
    { file: 'package.json', name: 'default', ranges: textsOf(catalog) },
    ...Object.entries(isRecord(catalogs) ? catalogs : {}).map(([name, of]) => ({ file: 'package.json', name, ranges: textsOf(of) })),
  ])
}

/** One `key: value` in YAML. `at` is where the value begins in the line. */
interface Entry {
  indent: number
  key: string
  value: string
  at: number
}

/** `react`, `'@pyreon/core'` or `"@pyreon/core"`: a name, or a range. Not what YAML reads as something else (`{`, `&`, `*`, `|`, `<<`). */
const plainOf = (text: string): string | null => {
  const quoted = /^(?:'([^'\\]*)'|"([^"\\]*)")$/.exec(text)
  if (quoted) return quoted[1] ?? quoted[2]!

  // `>`, `>-` and `>2` begin a text over several lines.
  return /^[\w^~=>][^'"{}[\]&|]*$/.test(text) && !/^>[-+\d]*$/.test(text) ? text : null
}

/** `null` when it is none, or one that could mean more than it says. */
function entryOf(line: string): Entry | null {
  const indent = line.length - line.trimStart().length
  const comment = line.search(/\s#/)
  const text = (comment === -1 ? line : line.slice(0, comment)).trimEnd()
  const colon = text.search(/:(?:\s|$)/)
  if (colon === -1 || line.slice(0, indent).includes('\t')) return null
  const key = plainOf(text.slice(indent, colon).trimEnd())
  const written = text.slice(colon + 1).trimStart()
  const value = written === '' ? '' : plainOf(written)

  return key === null || value === null ? null : { indent, key, value, at: text.length - written.length + Number(value !== written) }
}

/** One range of a catalog in YAML. */
interface Line {
  catalog: string
  package: string
  range: string
  /** Where the range is in the text. */
  at: number
}

/** The top-level key when it is one of the two. Not `catalogMode`, which is a setting. */
const sectionOf = (line: string): string | undefined => /^(['"]?)(catalogs?)\1\s*:/.exec(line)?.[2]

/**
 * The entries of `catalog:` and `catalogs:`, line by line, so that a range can be replaced where it stands and the rest of the
 * file stays as it is. What a reading line by line cannot tell for certain ends the command, before anything is written.
 */
function linesOf(yaml: string): Line[] {
  const found: Line[] = []
  let section: string | undefined
  /** In `catalogs:`, the one the lines belong to. */
  let named: Entry | undefined
  let start = 0
  for (const [index, line] of yaml.split('\n').entries()) {
    const at = start
    start += line.length + 1
    if (/^\s*(?:#|$)/.test(line)) continue
    const isTop = !/^\s/.test(line)
    if (isTop) [section, named] = [sectionOf(line), undefined]
    if (section === undefined) continue
    const entry = entryOf(line) ?? cannotRead(line, index)
    const isName = entry.value === ''
    if (isTop) {
      if (!isName) cannotRead(line, index)
    } else if (section === 'catalogs' && isName && (named?.indent ?? entry.indent) === entry.indent) named = entry
    else if (isName || (section === 'catalogs' && entry.indent <= (named?.indent ?? Infinity))) cannotRead(line, index)
    else found.push({ catalog: named?.key ?? 'default', package: entry.key, range: entry.value, at: at + entry.at })
  }

  return found
}

function cannotRead(line: string, index: number): never {
  throw new UpgradeStopped(
    `[Pyreon] ${PNPM}:${index + 1}: this command reads a catalog line by line and cannot read \`${line.trim()}\`. Write one package on each line, such as \`'@pyreon/core': ^0.61.0\`, and run it again. Nothing was changed.`,
  )
}

function inYaml(yaml: string): Catalog[] {
  const byName = new Map<string, Catalog>()
  for (const line of linesOf(yaml)) {
    const catalog = byName.get(line.catalog) ?? { file: PNPM, name: line.catalog, ranges: {} }
    catalog.ranges[line.package] = line.range
    byName.set(line.catalog, catalog)
  }

  return [...byName.values()]
}

const textOf = (path: string): string | null => (existsSync(path) ? readFileSync(path, 'utf8') : null)

/** The catalogs of the workspace that `root` is the root of, or `undefined` when none of them has a `@pyreon/*` package. */
export function catalogsOf(root: string): Catalogs | undefined {
  const pkg = readJson(join(root, 'package.json'))
  const yaml = textOf(join(root, PNPM))
  const catalogs = [...(pkg ? inPackageJson(pkg) : []), ...(yaml?.includes('@pyreon/') ? inYaml(yaml) : [])]
  const all = catalogs.filter(({ ranges }) => Object.keys(ranges).some((name) => name.startsWith('@pyreon/')))
  if (all.length === 0) return undefined
  const globs = [...((pkg && workspaceGlobsFromPackageJson(pkg)) ?? []), ...((yaml !== null && workspaceGlobsFromPnpmYaml(yaml)) || [])]
  const isIn = (folder: string, given: readonly string[]): boolean => given.some((glob) => globMatchesDir(glob.replace(/^!?(?:\.\/)?/, ''), folder))
  const [without, members] = [globs.filter((glob) => glob.startsWith('!')), globs.filter((glob) => !glob.startsWith('!'))]

  // Only a member can ask for a `catalog:`, so one that does is a member, however the glob is written (`apps/shop-*`).
  return { all, isMember: ({ folder, manifest }) => !isIn(folder, without) && (usesCatalog(manifest) || isIn(folder, members)) }
}

/** The nearest root above `folder` that has a catalog with `@pyreon/*` packages. */
export const rootWithCatalog = (folder: string): string | undefined => upwards(dirname(folder)).find((at) => catalogsOf(at) !== undefined)

/** What `range` stands for: the entry of its catalog, or itself. The same catalog can be in two files, for Bun and for pnpm: the lower one counts. */
export function lookedUp(name: string, range: string, { all }: Catalogs): string {
  const catalog = catalogOf(range)
  const found = catalog === null ? [] : all.filter((c) => c.name === catalog).flatMap(({ ranges }) => ranges[name] ?? [])
  const lowest = lowestDeclared(Object.fromEntries(found.entries()))

  return found.find((one) => rangeStart(one) === lowest) ?? found[0] ?? range
}

/** `text` of the file with the new ranges in their places. */
export function raiseCatalogs(text: string, file: string, changes: readonly PlacedChange[]): string {
  const raised = (catalog: string, name: string): string | undefined => changes.find((c) => c.catalog === catalog && c.name === name)?.to
  if (file === PNPM) {
    // From the end, so that the places before stay where they are.
    return linesOf(text).reduceRight((next, { catalog, package: name, range, at }) => `${next.slice(0, at)}${raised(catalog, name) ?? range}${next.slice(at + range.length)}`, text)
  }
  const pkg = JSON.parse(text) as Record<string, unknown>
  const raise = (of: unknown, catalog: string): void => {
    if (isRecord(of)) for (const name of Object.keys(of)) of[name] = raised(catalog, name) ?? of[name]
  }
  for (const { catalog, catalogs } of placesIn(pkg)) {
    raise(catalog, 'default')
    for (const [name, of] of Object.entries(isRecord(catalogs) ? catalogs : {})) raise(of, name)
  }

  return `${JSON.stringify(pkg, null, 2)}\n`
}
